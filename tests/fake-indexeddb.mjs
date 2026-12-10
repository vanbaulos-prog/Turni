function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

class FakeRequest {
  result = undefined;
  error = null;
  onsuccess = null;
  onerror = null;
  onupgradeneeded = null;
}

class FakeObjectStoreNames {
  constructor(database) {
    this.database = database;
  }

  contains(name) {
    return this.database.stores.has(name);
  }
}

class FakeObjectStore {
  constructor(transaction, name) {
    this.transaction = transaction;
    this.name = name;
  }

  get(key) {
    const request = new FakeRequest();
    this.transaction.enqueue(() => {
      request.result = clone(this.transaction.database.stores.get(this.name).get(key));
      request.onsuccess?.({ target: request });
    }, request);
    return request;
  }

  put(value, key) {
    const request = new FakeRequest();
    this.transaction.enqueue(() => {
      const failure = this.transaction.database.indexedDB.takePutFailure(this.name, key);
      if (failure) throw failure;

      this.transaction.pendingWrites.push({
        storeName: this.name,
        key,
        value: clone(value)
      });
      request.result = key;
      request.onsuccess?.({ target: request });

      if (this.transaction.database.indexedDB.shouldAbortAfterPut(this.name, key)) {
        this.transaction.abort();
      }
    }, request);
    return request;
  }
}

class FakeTransaction {
  constructor(database, storeNames, mode) {
    this.database = database;
    this.storeNames = new Set(storeNames);
    this.mode = mode;
    this.pendingWrites = [];
    this.pending = 0;
    this.completeScheduled = false;
    this.aborted = false;
    this.error = null;
    this.oncomplete = null;
    this.onerror = null;
    this.onabort = null;
  }

  objectStore(name) {
    if (!this.storeNames.has(name)) throw new Error(`Object store fuori transazione: ${name}`);
    if (!this.database.stores.has(name)) throw new Error(`Object store inesistente: ${name}`);
    return new FakeObjectStore(this, name);
  }

  enqueue(operation, request) {
    this.pending++;
    setTimeout(() => {
      if (this.aborted) {
        this.finishRequest();
        return;
      }

      try {
        operation();
      } catch (error) {
        request.error = error;
        this.error = error;
        request.onerror?.({ target: request });
        this.onerror?.({ target: this });
        this.abort();
      } finally {
        this.finishRequest();
      }
    }, 0);
  }

  finishRequest() {
    this.pending--;
    if (this.pending === 0) this.scheduleComplete();
  }

  scheduleComplete() {
    if (this.completeScheduled || this.aborted) return;
    this.completeScheduled = true;
    queueMicrotask(() => {
      if (!this.aborted) this.database.indexedDB.completeTransaction(this);
    });
  }

  commit() {
    if (this.mode === 'readwrite') {
      for (const write of this.pendingWrites) {
        this.database.stores.get(write.storeName).set(write.key, clone(write.value));
      }
    }
    this.oncomplete?.({ target: this });
  }

  abort() {
    if (this.aborted) return;
    this.aborted = true;
    this.database.indexedDB.recordAbort(this, this.pendingWrites.length);
    queueMicrotask(() => this.onabort?.({ target: this }));
  }
}

class FakeDatabase {
  constructor(indexedDB, name, version) {
    this.indexedDB = indexedDB;
    this.name = name;
    this.version = version;
    this.stores = new Map();
    this.objectStoreNames = new FakeObjectStoreNames(this);
  }

  createObjectStore(name) {
    if (this.stores.has(name)) throw new Error(`Object store già presente: ${name}`);
    this.stores.set(name, new Map());
    return { name };
  }

  transaction(storeNames, mode = 'readonly') {
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    for (const name of names) {
      if (!this.stores.has(name)) throw new Error(`Object store inesistente: ${name}`);
    }
    return new FakeTransaction(this, names, mode);
  }

  close() {}
}

export class FakeIndexedDB {
  constructor() {
    this.databasesByName = new Map();
    this.nextCompletionGate = null;
    this.putFailures = [];
    this.abortAfterPuts = [];
    this.lastAbort = null;
  }

  failNextPut({ storeName, key, error = new Error('Errore put simulato.') }) {
    this.putFailures.push({ storeName, key, error });
  }

  abortAfterPut({ storeName, key }) {
    this.abortAfterPuts.push({ storeName, key });
  }

  takePutFailure(storeName, key) {
    const index = this.putFailures.findIndex(failure =>
      failure.storeName === storeName && failure.key === key
    );
    if (index < 0) return null;
    return this.putFailures.splice(index, 1)[0].error;
  }

  shouldAbortAfterPut(storeName, key) {
    const index = this.abortAfterPuts.findIndex(rule =>
      rule.storeName === storeName && rule.key === key
    );
    if (index < 0) return false;
    this.abortAfterPuts.splice(index, 1);
    return true;
  }

  recordAbort(transaction, stagedWriteCount) {
    this.lastAbort = { transaction, stagedWriteCount };
  }

  open(name, version = 1) {
    const request = new FakeRequest();
    setTimeout(() => {
      let database = this.databasesByName.get(name);
      const needsUpgrade = !database;
      if (!database) {
        database = new FakeDatabase(this, name, version);
        this.databasesByName.set(name, database);
      }
      request.result = database;
      if (needsUpgrade) request.onupgradeneeded?.({ target: request });
      request.onsuccess?.({ target: request });
    }, 0);
    return request;
  }

  seed(name, storeData, version = 1) {
    const database = new FakeDatabase(this, name, version);
    for (const [storeName, records] of Object.entries(storeData)) {
      const store = new Map();
      for (const [key, value] of Object.entries(records)) store.set(key, clone(value));
      database.stores.set(storeName, store);
    }
    this.databasesByName.set(name, database);
    return database;
  }

  read(name, storeName, key) {
    const value = this.databasesByName.get(name)?.stores.get(storeName)?.get(key);
    return clone(value);
  }

  holdNextComplete() {
    let resolveHeld;
    let releaseTransaction;
    const held = new Promise(resolve => { resolveHeld = resolve; });
    this.nextCompletionGate = transaction => {
      let released = false;
      releaseTransaction = () => {
        if (released) return;
        released = true;
        transaction.commit();
      };
      resolveHeld();
    };
    return {
      held,
      release: () => releaseTransaction?.()
    };
  }

  completeTransaction(transaction) {
    if (this.nextCompletionGate) {
      const hold = this.nextCompletionGate;
      this.nextCompletionGate = null;
      hold(transaction);
      return;
    }
    transaction.commit();
  }
}

export class FakeLocalStorage {
  constructor(initial = {}) {
    this.values = new Map(Object.entries(initial));
  }

  getItem(key) {
    return this.values.has(key) ? this.values.get(key) : null;
  }

  setItem(key, value) {
    this.values.set(String(key), String(value));
  }

  removeItem(key) {
    this.values.delete(key);
  }
}
