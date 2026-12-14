function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

class FakeRequest {
  result = undefined;
  error = null;
  transaction = null;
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

  getAll() {
    const request = new FakeRequest();
    this.transaction.enqueue(() => {
      request.result = [...this.transaction.database.stores.get(this.name).entries()]
        .sort(([first], [second]) => first < second ? -1 : first > second ? 1 : 0)
        .map(([, value]) => clone(value));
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

  delete(key) {
    const request = new FakeRequest();
    this.transaction.enqueue(() => {
      const failure = this.transaction.database.indexedDB.takeDeleteFailure(this.name, key);
      if (failure) throw failure;
      this.transaction.pendingWrites.push({ storeName: this.name, key, deleted: true });
      request.onsuccess?.({ target: request });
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
        const store = this.database.stores.get(write.storeName);
        if (write.deleted) store.delete(write.key);
        else store.set(write.key, clone(write.value));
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
    this.upgradeActive = false;
  }

  createObjectStore(name) {
    if (!this.upgradeActive) throw new Error('createObjectStore è disponibile soltanto durante un upgrade.');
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

class FakeVersionChangeTransaction {
  constructor(database) {
    this.db = database;
    this.mode = 'versionchange';
    this.error = null;
    this.aborted = false;
  }

  abort(error = new Error('Upgrade IndexedDB annullato.')) {
    if (this.aborted) return;
    this.aborted = true;
    this.error = error;
  }
}

export class FakeIndexedDB {
  constructor() {
    this.databasesByName = new Map();
    this.nextCompletionGate = null;
    this.putFailures = [];
    this.deleteFailures = [];
    this.abortAfterPuts = [];
    this.lastAbort = null;
  }

  failNextPut({ storeName, key, error = new Error('Errore put simulato.') }) {
    this.putFailures.push({ storeName, key, error });
  }

  failNextDelete({ storeName, key, error = new Error('Errore delete simulato.') }) {
    this.deleteFailures.push({ storeName, key, error });
  }

  takeDeleteFailure(storeName, key) {
    const index = this.deleteFailures.findIndex(failure => failure.storeName === storeName && failure.key === key);
    return index < 0 ? null : this.deleteFailures.splice(index, 1)[0].error;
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

  open(name, version) {
    const request = new FakeRequest();
    setTimeout(() => {
      const existingDatabase = this.databasesByName.get(name);
      const oldVersion = existingDatabase?.version || 0;
      const requestedVersion = version === undefined ? (oldVersion || 1) : version;

      if (existingDatabase && requestedVersion < oldVersion) {
        request.error = new Error('La versione richiesta è inferiore alla versione del database.');
        request.error.name = 'VersionError';
        request.onerror?.({ target: request });
        return;
      }

      const database = existingDatabase || new FakeDatabase(this, name, 0);
      request.result = database;

      if (requestedVersion === oldVersion) {
        request.onsuccess?.({ target: request });
        return;
      }

      const originalStores = new Map([...database.stores].map(([storeName, records]) => [
        storeName,
        new Map([...records].map(([key, value]) => [key, clone(value)]))
      ]));
      const transaction = new FakeVersionChangeTransaction(database);
      request.transaction = transaction;
      database.version = requestedVersion;
      database.upgradeActive = true;

      try {
        request.onupgradeneeded?.({
          target: request,
          oldVersion,
          newVersion: requestedVersion,
          transaction
        });
      } catch (error) {
        transaction.abort(error);
      } finally {
        database.upgradeActive = false;
      }

      queueMicrotask(() => {
        if (transaction.aborted) {
          database.stores = originalStores;
          database.version = oldVersion;
          request.error = transaction.error;
          request.onerror?.({ target: request });
          return;
        }

        database.version = requestedVersion;
        if (!existingDatabase) this.databasesByName.set(name, database);
        request.transaction = null;
        request.onsuccess?.({ target: request });
      });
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
