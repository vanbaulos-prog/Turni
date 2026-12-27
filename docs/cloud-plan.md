# TURNI — Piano tecnico cloud

## 1. Stato e perimetro

Documento di proposta con passo 1 implementato al §12 e passo 2 predisposto al §13, applicato e collaudato sul progetto di sviluppo al §14. Le successive decisioni approvate e la quarta migrazione dei profili sono al §15. Gli incarichi rimangono distinti. Base esaminata, commit `1927688f20453e2c730b02c3312096a08a4a2287`, messaggio `fix lavori e motion`. La directory di lavoro risultava pulita all'avvio dell'analisi. Alla prima analisi l'applicazione aveva cache v46 e 33 risorse. Consultati AGENTS.md, Design System, specifica motion e roadmap del Design System.

L'analisi iniziale ha prodotto questo documento attraverso letture del codice e consultazioni delle fonti ufficiali online. Gli incarichi successivi hanno autorizzato prima il passo 1 e poi il solo passo 2. I passi cloud ulteriori restano proposte da valutare.

Obiettivo proposto, accesso autenticato ai propri calendari da più dispositivi e condivisione controllata per calendario. Un calendario continua a rappresentare lo stesso insieme di turni condiviso fra i membri. L'assegnazione dei turni a dipendenti, squadre o singoli membri richiederebbe un ulteriore requisito di prodotto.

Nel repository e nella conversazione disponibile manca un confronto cloud precedente con decisioni recuperabili. Il confronto seguente valuta Supabase, Firebase e una soluzione Worker con database come alternative attuali. Le raccomandazioni di questo documento richiedono approvazione.

## 2. Modello attuale e punti di integrazione

I riferimenti di riga seguenti si riferiscono al commit di partenza.

| Area | Stato effettivo | Riferimenti |
| --- | --- | --- |
| Archivio | IndexedDB `turni-gloria`, versione 2. Store `calendars`, `turni`, `tipologieTurno`. Turni e tipologie sono snapshot per calendario | `src/services/storage.js`, righe 3–19, 541–591 |
| Calendario | `id`, `originId`, `name`, `createdAt`, `updatedAt`, `revision`. Creazione e rinomina verificano nomi duplicati | `storage.js`, `createCalendar` riga 343, `renameCalendar` riga 397 |
| Salvataggio | `saveCalendarState(calendarId, state, expectedRevision)` confronta la revisione e scrive calendario, turni e tipologie nella stessa transazione. Incremento della revisione solo al successo | `storage.js`, riga 626 |
| Stato attivo | `activeCalendarId`, `calendarRevision`, mappa `shifts`, array `shiftTypes`. Il salvatore restituisce `saved`, `conflict`, `pending-realignment`, `calendar-not-found` o errore | `src/services/active-calendar.js`, righe 67–193 |
| Coordinamento | Il coordinatore impedisce operazioni concorrenti sullo stato in memoria della stessa pagina. La revisione IndexedDB protegge fra schede | `src/services/operation-coordinator.js`, riga 2 |
| Turno | Mappa per data civile `YYYY-MM-DD`, ciascuna con più voci. Voce canonica con `id`, `typeId`, `kind`, eventuali `startTime`, `endTime`, `endDate`. Sono ancora interpretati formati legacy | `src/services/shift-utils.js`, `getShiftInterval`, `normalizeShiftDay`, `normalizeShifts` |
| Regole temporali | Giornata intera oppure durata positiva inferiore a 24 ore. Rollover notturno. Conflitti verificati su intervalli semiaperti, anche fra giornate adiacenti | `shift-utils.js`, `getShiftInterval`, `findShiftConflicts` |
| Tipologie | `id`, `code`, `description`, `color`, `archived`. Sigla attiva univoca secondo normalizzazione corrente. Modifica di una tipologia usata crea un nuovo ID e archivia la precedente | `src/services/type-utils.js`, righe 7–40. `src/components/edit-config.js`, righe 1340–1420 |
| Inserimento | Accumula la bozza, valida tipologie, ID e sovrapposizioni, applica lo snapshot e ripristina lo stato su errore. Svuota la bozza dopo il successo | `src/components/manual.js`, righe 515–603 |
| Modifica e tipologie | Salvataggio tramite callback condivisa, conservazione della proposta e recupero esplicito del conflitto. Conferme e contesti invalidabili attraversano attese asincrone | `edit-config.js`, controller righe 63 e 733, `persistTypes` intorno alla riga 950. `src/app.js`, `recoverActiveCalendarConflict` riga 856 |
| Catalogo e avvio | Creazione, cambio, rinomina e cancellazione direttamente collegati alle API locali. Normalizzazione iniziale può scrivere | `app.js`, righe 617–834 e 954–1098. `active-calendar.js`, riga 195 |
| Lettura UI | Mese, Settimana, Elenco e dettaglio derivano dallo stato in memoria. Riutilizzabili con snapshot caricati dal cloud | `src/components/calendar.js`, righe 151, 197, 350, 461, 554 |
| Backup | Formato `turni-backup`, versione 1. Export coerente di tutti i calendari in una transazione. Include tipi archiviati, ID e origine, esclude revisioni e utenti | `src/services/backup.js`, riga 25. `storage.js`, riga 555 |
| Ripristino | Limite attuale 20 MiB, validazione, anteprima, conferma e importazione additiva atomica. ID calendario nuovi, rinomine ricalcolate al commit, gestione collisioni di origine. Segnala riferimenti a tipologie mancanti | `src/services/backup-preview.js`, righe 5, 59, 114. `backup-import.js`, riga 5. `storage.js`, riga 191 |
| Esportazione ICS | Identità degli eventi derivata da `originId` e ID del turno. Trasporto cloud deve conservarne la stabilità | `src/services/ics.js`, righe 34 e 45 |
| Preferenze e legacy | Ultimo calendario attivo in LocalStorage. Rimangono API legacy `loadState`/`saveState` e relativi recuperi locali | `src/services/calendar-preferences.js`, righe 8 e 18. `storage.js`, righe 798 e 895 |
| PWA | Cache del solo shell con elenco esplicito, GET e stessa origine. Backend remoto attualmente escluso. Registrazione indipendente dal modulo principale | `sw.js`. `src/services/app-update.js`. Contratto nel Design System §9 |

Conseguenza tecnica, cambiare soltanto il salvatore lascerebbe catalogo, backup, ripristino e avvio collegati al database locale. Occorre un punto di accesso comune per tutte le operazioni, conservando i contratti applicativi già usati dagli editor.

## 3. Scelta del backend

### Supabase e PostgreSQL, scelta raccomandata

Il modello calendario → membri → tipologie → turni beneficia di chiavi esterne, transazioni, vincoli e controlli di accesso per riga. Supabase fornisce Auth, API e chiamate a funzioni PostgreSQL. La proposta concentra scritture e revisioni in funzioni atomiche, conservando HTML/CSS/JavaScript vanilla e i componenti esistenti. RLS applica l'isolamento nel database. [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [funzioni database](https://supabase.com/docs/guides/database/functions)

Il lavoro specifico di TURNI riguarda cache locale, bozze, recupero dei conflitti e richieste dall'esito incerto. Prima versione proposta con salvataggi online e consultazione offline. Una futura coda di scritture offline richiederebbe un intervento dedicato.

### Firebase Auth e Cloud Firestore

Alternativa valida se l'obiettivo dominante diventa la sincronizzazione offline pronta nel client. Firestore offre persistenza offline e scritture accodate. I vincoli fra documenti, la revisione dell'intero calendario e le versioni delle tipologie richiederebbero una modellazione specifica. Le transazioni falliscono offline e gli aggiornamenti concorrenti sullo stesso documento seguono il comportamento descritto da Firebase, da integrare con le regole applicative di TURNI. [Persistenza offline](https://firebase.google.com/docs/firestore/manage-data/enable-offline), [transazioni](https://firebase.google.com/docs/firestore/manage-data/transactions)

Prezzi dipendenti da letture, scritture, storage e traffico, con quote gratuite. Il costo cresce anche con listener e riletture. Servirebbe un budget misurato sul modello documentale effettivo. [Prezzi Firestore](https://firebase.google.com/docs/firestore/pricing)

### Cloudflare Worker con D1 oppure backend dedicato con PostgreSQL gestito

Worker e D1 offrono costi iniziali contenuti e API personalizzabili. Richiedono progettazione e manutenzione di autenticazione, autorizzazioni, API, revisioni e gestione degli inviti. Un Worker che gestisce un unico documento JSON introdurrebbe contesa sull'intero archivio e ulteriori responsabilità di concorrenza. I dati di Turni resterebbero relazionali nella proposta cloud. [Prezzi Workers](https://developers.cloudflare.com/workers/platform/pricing/), [prezzi D1](https://developers.cloudflare.com/d1/platform/pricing/)

Un backend dedicato con PostgreSQL gestito conserva gli stessi vantaggi relazionali ma aggiunge un servizio da distribuire e monitorare. Ha senso quando emergono integrazioni o requisiti di backend che Supabase non copre. Per il perimetro attuale Supabase riduce il lavoro operativo.

## 4. Schema relazionale proposto

| Tabella | Campi essenziali e vincoli |
| --- | --- |
| `auth.users` | Identità gestita da Supabase Auth |
| `profiles` | `user_id` UUID PK/FK verso Auth, nome visualizzato, timestamp. Email e credenziali rimangono nel servizio Auth |
| `calendars` | `id` UUID PK, `owner_id`, `name`, `name_key`, `origin_id` UUID, `revision` bigint, `access_revision` bigint, timestamp server, `deleted_at` opzionale. Revisione iniziale zero |
| `calendar_members` | PK composta `calendar_id,user_id`, `role` editor/viewer, timestamp. Il proprietario è determinato da `calendars.owner_id`. Un solo percorso autorevole per la proprietà |
| `shift_types` | PK composta `calendar_id,id`, ID testo compatibile con quelli esistenti, `code`, `description`, `color`, `archived`, ordinamento stabile. FK calendario |
| `shifts` | PK composta `calendar_id,id`, ID testo, `day` date, `kind`, `type_id`, orari locali, `end_day`, `position`. FK composta alla tipologia e al calendario |
| `calendar_invitations` | ID, calendario, email destinatario con confronto definito, ruolo, scadenza, stato, digest del token. Dati accessibili al proprietario e al percorso sicuro di accettazione |
| `operation_receipts` | PK `actor_id,operation_id`, tipo operazione, impronta del payload, risultato essenziale, timestamp. Ricevuta e modifica nella stessa transazione |

Regole dello schema proposte:

- Calendario di proprietà dell'utente oppure condiviso mediante appartenenza. `user_id` viene sempre dalla sessione verificata. L'API ignora tentativi del client di assegnare autore o proprietario arbitrari.
- Nomi univoci nel catalogo posseduto da un utente. Due proprietari possono avere calendari omonimi condivisi con la stessa persona, che vedrà anche il proprietario per distinguerli. Questa è una differenza di prodotto da approvare rispetto al catalogo locale unico.
- `name_key` riproduce trim, NFC e confronto senza distinzione di maiuscole, conservando gli accenti. Una collation PostgreSQL/ICU candidata va confrontata con casi reali dell'attuale `Intl.Collator('en', sensitivity='accent')`. Nessuna equivalenza viene presunta. Lo stesso criterio governa rinomina e nomi importati.
- `origin_id` univoco fra calendari attivi dello stesso proprietario. Importazione e creazione serializzano le decisioni sul catalogo del proprietario. La condivisione conserva il medesimo calendario e la medesima origine. Le copie indipendenti seguono il contratto di collisione attuale.
- Sigle attive univoche per calendario secondo normalizzazione equivalente a `normalizeTypeCode`. Le tipologie archiviate restano referenziabili. Tipologia usata modificabile soltanto creando una nuova versione e archiviando quella precedente. Cancellazione ammessa solo se inutilizzata.
- ID dei turni e delle tipologie rimangono testi con unicità per calendario, perché oggi esistono ID come `M2` e ID legacy. Ordinamento di tipi e voci di una giornata esplicito per ricostruire gli array senza variazioni visive.
- Date e orari restano civili, con le regole attuali di durata e rollover. Il codice attuale usa UTC come asse di confronto per questi valori. La prima fase conserva tale semantica, evitando conversioni implicite fra fusi. Una futura gestione di fusi e ora legale richiederà specifica separata.
- Validazione lato server di intervalli, riferimenti, colori, sigle e sovrapposizioni per le nuove operazioni. I controlli JS restano utili per feedback immediato. Il caricamento di dati storici avviene attraverso un percorso distinto con diagnostica.
- Backup v1 può contenere tipologie incomplete, riferimenti mancanti e sovrapposizioni storiche. Prima del ripristino cloud occorre una classificazione esplicita. Proposta iniziale, anteprima segnala incompatibilità e impedisce il commit cloud, conservando file e percorso locale. Il formato resta leggibile. Una rappresentazione cloud permissiva richiederebbe una decisione ulteriore.
- Revisioni bigint restituite entro il limite sicuro JavaScript attualmente richiesto. Raggiunto il limite, errore esplicito. Timestamp server usati per audit e visualizzazione, revisione usata per il confronto.

## 5. Accesso e permessi

| Operazione | Proprietario | Editor | Viewer |
| --- | --- | --- | --- |
| Leggere calendario, tipologie e turni | Sì | Sì | Sì |
| Esportare dati letti in JSON/ICS | Sì | Sì | Sì |
| Inserire, modificare, eliminare turni | Sì | Sì | Nessun permesso |
| Gestire tipologie e versioni | Sì | Sì | Nessun permesso |
| Rinominare/eliminare calendario | Sì | Nessun permesso | Nessun permesso |
| Invitare, revocare, cambiare ruoli | Sì | Nessun permesso | Nessun permesso |
| Creare/importare calendari propri | Sì | Sì, sul proprio account | Sì, sul proprio account |

RLS su tutte le tabelle esposte, lettura subordinata a proprietario o appartenenza. Utente anonimo senza accesso ai dati cloud. Lettura dei profili altrui limitata alle informazioni indispensabili per la condivisione. Email di altri utenti escluse dalle query generali. Policy sui membri implementate con helper controllati per evitare ricorsione fra policy.

Le scritture passano da RPC con diritti strettamente definiti. Revocare INSERT/UPDATE/DELETE diretti alle tabelle applicative per i ruoli client, così ogni modifica attraversa revisione e validazione. Eventuali funzioni `SECURITY DEFINER` richiedono `search_path` fissato, nomi qualificati, verifica esplicita dell'identità e dei permessi, EXECUTE concesso soltanto ai ruoli previsti. Le funzioni ausiliarie privilegiate restano fuori dallo schema esposto. [Sicurezza funzioni](https://supabase.com/docs/guides/database/functions)

Proprietà trasferibile solo con azione dedicata e verifica del destinatario. Cancellazione account richiede trasferimento o eliminazione dei calendari posseduti. Inviti inizialmente riservati al proprietario, scadono e sono accettabili soltanto dalla corrispondente identità verificata. La modifica dei membri usa lo stesso lock del calendario delle scritture, in modo da ordinare revoche e salvataggi.

URL progetto e chiave pubblicabile possono stare nella configurazione client. Credenziali database, chiave segreta/service-role e segreti SMTP risiedono nell'infrastruttura amministrativa. Il client non riceve privilegi amministrativi. Le dipendenze SDK vanno approvate, fissate a versione e distribuite con il shell per conservare la robustezza di avvio.

## 6. API e modifiche concorrenti

Introdurre un repository applicativo scelto all'avvio per tutto il contesto, locale oppure cloud. Il coordinatore attuale continua a proteggere lo stato della pagina. Un errore cloud lascia la sessione nel percorso cloud con un errore recuperabile e la proposta conservata.

Primo contratto proposto:

- `listCalendars`, `loadCalendarState`, `createCalendar`, `renameCalendar`, `deleteCalendar`.
- `saveCalendarState(id, snapshot, expectedRevision, operationId)` e lettura della ricevuta dell'operazione.
- `readAllCalendarSnapshots` per export coerente, `previewBackupImport` e `importCalendarSnapshots` per importazione atomica.
- Operazioni dedicate per inviti e membri. Gli altri componenti ricevono il repository o le callback già usate.

La prima implementazione cloud accetta snapshot completi per ridurre la variazione dei controller. PostgreSQL conserva righe normalizzate. La RPC confronta snapshot precedente e proposto, applica le differenze nella stessa transazione e verifica anche le regole sulle tipologie usate. Snapshot completo richiede limiti misurati di dimensione e tempo prima del rilascio. Operazioni puntuali sono una futura ottimizzazione basata sulle misure.

Protocollo di scrittura:

1. Catturare account, calendario, generazione del contesto, revisione e proposta immutabile. Assegnare un `operationId` stabile al tentativo logico.
2. Nella transazione server acquisire un lock per chiave di operazione, verificare ricevuta e corrispondenza del payload, bloccare la riga calendario, controllare accesso, esistenza e revisione. Ordinamento dei lock definito e uniforme per batch e modifiche ai membri.
3. Revisione diversa restituisce conflitto senza applicare lo snapshot. Revisioni uguali consentono validazione e scrittura atomica di tutti i dati e incremento singolo. Creazione/rinomina/importazione bloccano anche il catalogo del proprietario per risolvere nomi e origini.
4. Registrare la ricevuta nella stessa transazione. Rispondere con revisione e risultato effettivi. Una richiesta duplicata con la stessa chiave e payload restituisce il risultato già registrato. Payload diverso con la stessa chiave restituisce errore.
5. Se arriva un conflitto, conservare proposta e campi. Caricare il nuovo snapshot su azione esplicita e richiedere un nuovo salvataggio dopo riesame, seguendo il contratto attuale.
6. Su timeout dopo invio, l'esito è incerto. Verificare la ricevuta e consentire il ritentativo della stessa operazione. La mancanza temporanea di una ricevuta non dimostra l'annullamento. Duplicati simultanei vengono serializzati dal server. Conservare le ricevute per tutta la durata del calendario nella prima versione e documentarne la pulizia prima di introdurre scadenze.
7. Risultato tardivo relativo a un contesto abbandonato aggiorna la cache soltanto per l'account/calendario originari, se ancora ammesso. La schermata corrente conserva il proprio contesto. Un commit riuscito resta riuscito anche se il client ha annullato la richiesta HTTP.

Le modifiche ai permessi incrementano `access_revision`. I salvataggi dei dati e dei nomi incrementano `revision`. Il lock comune ordina revoca e salvataggio. Cancellazione lascia una tombstone per distinguere calendario rimosso e problemi di rete, con politica di conservazione da fissare. Due dispositivi che salvano dalla stessa revisione producono un successo e un conflitto, anche se hanno modificato giorni diversi. È una prima scelta conservativa coerente con Turni.

Caricamento dello snapshot e revisione devono provenire da una lettura coerente. Export di più calendari usa una RPC con unica lettura transazionale coerente e ACL applicate, evitando richieste separate che combinano revisioni diverse.

Ricaricare catalogo/revisione alla ripresa della pagina e dopo le operazioni, con richieste accorpate e limitate. Realtime può segnalare che i dati vanno riletti in una tappa successiva. Le notifiche perse vengono recuperate mediante rilettura. Durante una bozza si segnala il cambiamento, mantenendo i campi e il salvataggio protetto dalla revisione. [Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes)

## 7. Offline, sessione e PWA

Prima versione cloud proposta:

| Situazione | Comportamento |
| --- | --- |
| Primo accesso senza rete | Shell disponibile se già installato. Accesso cloud richiede connessione. Disponibile il percorso locale separato |
| Account già usato su dispositivo fidato | Consultazione dell'ultimo snapshot locale completo, con indicazione di dati offline e data dell'ultima lettura |
| Modifica senza connessione | Preparazione e conservazione della bozza locale. Il comando finale richiede la connessione e verifica revisione e autorizzazioni |
| Connessione persa durante un salvataggio | Stato di verifica dell'esito. Risoluzione tramite ricevuta prima di offrire un nuovo salvataggio logico |
| Ritorno online | Rilettura di sessione, catalogo, permessi e revisione. Bozza da riesaminare prima dell'invio, senza invii automatici |
| Logout/cambio account | Conferma per bozze, invalidazione callback, chiusura sottoscrizioni e rimozione della cache privata del precedente account. I dati del percorso locale rimangono separati |
| Ruolo revocato | Blocco immediato di nuove scritture appena rilevato, eliminazione delle copie cloud locali interessate e uscita dalla schermata secondo un percorso accessibile |

Creare un database IndexedDB cloud separato, con chiavi che includano progetto, utente e calendario. Snapshot e revisione memorizzati insieme dopo verifica. Bozze persistenti introdotte esplicitamente, perché i controller attuali conservano proposte soprattutto in memoria e il salvataggio della bozza non è già un servizio condiviso. Ogni bozza conserva contesto, revisione base, payload e operazione incerta eventuale. Un errore quota/spazio viene comunicato prima di promettere la conservazione dopo la chiusura.

Consultazione offline privata da abilitare su dispositivo fidato. La revoca remota non può cancellare dati da un dispositivo disconnesso. Anche la scadenza della sessione offline deve avere una politica di prodotto esplicita. Proposta, cache leggibile offline solo con account precedentemente verificato e consenso al dispositivo fidato, sessione da riconvalidare per qualunque scrittura. Logout locale elimina i dati privati anche se la revoca remota della sessione deve attendere la rete.

Il Service Worker continua a gestire risorse statiche versionate. Dati e risposte Auth/API esclusi da Cache Storage. Se in futuro si aggiungono endpoint della stessa origine, manterranno esclusione esplicita dall'elenco del shell. Registrazione autonoma, aggiornamenti in attesa, protezione bozze e assenza di ricaricamenti forzati restano parte del contratto. Compatibilità API con la versione precedente del client durante la sovrapposizione di versioni PWA. Cache incrementata solo negli interventi applicativi autorizzati.

## 8. Passaggio dai dati locali al cloud e backup

I dati attuali sono di prova. Il primo account cloud parte da un calendario nuovo vuoto con tipologie iniziali valide. Il passaggio avviene con scelta esplicita della modalità. Nessun caricamento automatico del database locale durante il login. Il percorso locale rimane disponibile durante il collaudo.

Importazione volontaria da JSON disponibile quando il percorso cloud di ripristino è pronto. Il server valida nuovamente file, permessi e limiti. Una conferma annullata conserva l'anteprima. Letture obsolete e cambi di account invalidano il contesto. L'import crea calendari posseduti dall'utente, con ID nuovi, rinomine e collisioni di origine risolte al commit. Il risultato compare dopo commit. Una stessa operazione dall'esito incerto usa la ricevuta per evitare importazioni doppie. Una nuova conferma esplicita costituisce una nuova importazione additiva.

Il limite locale di 20 MiB non è assunto automaticamente sostenibile da una RPC. La tappa backup misura dimensioni serializzate, tempi e limiti del progetto. Se serve un limite cloud inferiore, la UI lo comunica prima dell'invio. Un caricamento suddiviso con area temporanea e commit atomico richiede un progetto dedicato prima di promettere equivalenza completa. Nessun import parziale viene presentato come successo.

Export JSON conserva formato v1 e origini, con snapshot dei soli calendari accessibili. Dati Auth, membri, inviti e ricevute rimangono fuori dal file portabile. Backup operativo del database copre anche questi dati secondo le procedure del provider. Conservazione degli UID ICS verificata attraverso trasporto e ripristino. Separare le copie indipendenti secondo il contratto esistente.

Per il rilascio del nuovo percorso usare un ambiente di collaudo su origine separata, con progetto cloud dedicato e dati sintetici. Distribuire poi il client cloud con selezione esplicita, mantenendo disponibile l'ultima versione locale funzionante su origine separata. Dopo i criteri di accettazione si può scegliere il cloud come percorso principale. Il ripristino del client precedente richiede compatibilità server e conserva i dati già presenti nel cloud. La cancellazione dei dati locali di prova resta un'azione esplicita successiva.

## 9. Passi piccoli e verificabili

Ogni tappa richiede approvazione prima di modificare l'app. I test elencati vanno predisposti ed eseguiti secondo l'incarico futuro. Le prove con PostgreSQL, Auth e RLS reali sono distinte dai test con oggetti simulati.

| Passo | Modifiche e file probabili | Verifiche e criterio di uscita | Rischi e dipendenze | Configurazione esterna e costo indicativo mensile |
| --- | --- | --- | --- | --- |
| 0. Contratti e decisioni | Approvare questo piano, ruoli, offline, nomi condivisi, import incompatibili e accesso. Allineare Design System e guida | Casi d'uso con due utenti, due dispositivi, bozza, timeout e revoca completamente definiti | Requisiti di condivisione o assegnazione ancora da approvare | Scelta responsabile account e regione. 0 USD |
| 1. Confine di persistenza locale | Nuovo repository e adattatore locale. `storage.js`, `active-calendar.js`, `app.js`, `backup*.js`, callback degli editor. Nessuna UI cloud ancora | Test di contratto contro adattatore locale, suite esistente, export/import e conflitti invariati | Accessi diretti dimenticati, normalizzazione iniziale che scrive, API legacy | Nessun servizio. 0 USD |
| 2. Schema e autorizzazioni | Nuovi `supabase/migrations/*.sql`, policy, indici, funzioni lettura e ricevute. Test SQL dedicati | Database reale con anonimo, owner, editor, viewer, estraneo. Tentativi di scrittura diretta negati, vincoli e policy senza ricorsione | ACL incomplete, permessi privilegiati, collation. Dipende da passo 0 | Progetto sviluppo, regione preferibilmente UE, segreti amministrativi protetti. Free per sviluppo oppure quota progetto aggiuntivo |
| 3. Auth e sola lettura cloud | Nuovi `auth.js`, `cloud-repository.js`, configurazione pubblica, accesso/logout, adattamento `app.js`, `index.html`, stili e shell | Login, recupero accesso, scadenza/refresh, account A→B, snapshot coerente, annullamento di richieste obsolete, avvio senza backend | SDK da approvare e fissare, redirect PWA, isolamento cache. Dipende da 1–2 | Auth, URL consentiti, dominio HTTPS collaudo, SMTP e template. Free sviluppo, email secondo provider |
| 4. Scritture e concorrenza | RPC snapshot/create/rename/delete, idempotenza e adapter. Aggancio a `createActiveCalendarSaver`, gestione esito incerto | Due connessioni reali alla stessa revisione, rollback, doppio invio, risposta persa dopo commit, revoca durante scrittura, notturni e versioni tipologie. Successo mostrato solo dopo commit | Snapshot grandi, deadlock, differenze JS/SQL, aggiornamento ottimistico dei controller. Dipende da 2–3 | Monitoraggio errori e tempi, budget richieste. Stesso progetto, nessun servizio aggiuntivo previsto |
| 5. Cache e bozze offline | Nuovi `cloud-cache.js`, `draft-store.js`, integrazione manuale/modifica e `app.js`. Shell e manifest solo dove necessario | IndexedDB reale, quota esaurita, riavvio PWA, bozza recuperata, offline→online con conflitto, logout offline, sospensione Android, aggiornamento con bozza | Dati privati sul dispositivo, sessione offline, migrazione cache, geometria e tastiera. Dipende da 3–4 | Dispositivi di prova. Stesso budget backend, riletture accorpate |
| 6. Backup JSON e ICS cloud | Adapter dei servizi backup, RPC coerente export/import, ripristino e share con snapshot cloud | Round trip, rename concorrente, limite file, riferimenti mancanti, cancellazione conferma, doppio invio dopo commit, calendario attivo invariato, UID ICS stabili | Formati permissivi locali, payload grande, importazione atomica. Dipende da 4 e contratto compatibilità | Backup operativo e spazio per dump. Stesso progetto più conservazione copie |
| 7. Membri e condivisione | UI circoscritta Impostazioni, RPC ruoli/inviti, eventuale funzione server per email, ACL riutilizzate | Accettazione scaduta/duplicata, identità errata, ruolo cambiato, eliminazione/trasferimento, accesso diretto negato. Due browser/account reali | Privacy email, callback obsolete, cache revocata, impossibilità di ritiro offline. Dipende da 2–6 | SMTP produzione, template, rate limit, log privi di payload personali. Costo email da preventivare |
| 8. Collaudo e rilascio graduale | Configurazione produzione, CI per SQL/client, shell versionato, guida e procedure rollback/restore. Realtime opzionale dopo baseline | Suite completa autorizzata, prove Android/iOS/PWA, accessibilità, tempi misurati, restore database in collaudo, vecchio client con API nuova | Versioni PWA simultanee, costi e allarmi, incompatibilità delle migrazioni | Progetto produzione Pro, sviluppo separato, dominio/SMTP, backup esterno. Circa 25–35 USD base backend secondo ambienti |

Durante ogni tappa applicativa mantenere il funzionamento locale verificato. Le migrazioni database seguono espansione compatibile, rilascio client e rimozione differita dei contratti vecchi. Una semplice scelta di modalità non sostituisce un ambiente separato per le prove distruttive.

## 10. Costi e configurazione operativa

Stime basate sui listini consultati durante l'analisi. Importi in USD al mese, tasse, cambio, dominio, email, lavoro di sviluppo e servizi aggiuntivi esclusi. Volumi di TURNI ancora da misurare. Ipotesi di partenza, piccolo gruppo, dati testuali, assenza di allegati e traffico entro quote incluse.

- Supabase Free per prototipo, 0 USD, database 500 MB e possibili pause dopo una settimana di inattività. Produzione proposta su Pro da 25 USD con primo progetto incluso. Un ulteriore progetto parte da 10 USD al mese. Budget base produzione più collaudo a pagamento circa 35 USD, oppure circa 25 USD con sviluppo in organizzazione Free separata compatibilmente con i limiti. [Listino Supabase](https://supabase.com/pricing)
- Pro include backup giornalieri con conservazione di 7 giorni. Free richiede esportazioni organizzate dall'operatore. Proporre anche un dump periodico esterno e una prova di ripristino. PITR opzionale da 100 USD al mese secondo il listino consultato. Frequenza backup e obiettivi di recupero da approvare prima dei dati reali. [Backup Supabase](https://supabase.com/docs/guides/platform/backups), [listino](https://supabase.com/pricing)
- SMTP personalizzato per produzione, con budget separato e verifica limiti, consegna e recupero account. Il servizio email predefinito Supabase ha restrizioni che ne limitano l'uso per utenti reali. [SMTP Auth](https://supabase.com/docs/guides/auth/auth-smtp)
- Firebase offre quote gratuite e fatturazione a consumo. Preventivo da costruire dopo modello dei documenti e numero di letture, scritture e listener. L'offline integrato riduce parte del lavoro client, mentre i vincoli del dominio restano da realizzare. [Prezzi Firestore](https://firebase.google.com/docs/firestore/pricing)
- Cloudflare Workers ha un piano gratuito e un piano a pagamento da 5 USD al mese. D1 aggiunge metriche per righe e spazio. Auth, posta e manutenzione dell'API entrano nel costo complessivo. [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/)

Configurazione fuori dal repository prima del rilascio:

1. Account amministrativo con autenticazione forte, organizzazione, fatturazione, proprietario operativo e regione del database. Verificare requisiti di trattamento dei dati con il servizio scelto prima di caricare dati personali.
2. Progetti distinti sviluppo/collaudo e produzione, URL HTTPS, redirect Auth esatti, flusso recupero account, SMTP con dominio verificato. Confermare accesso iniziale proposto via email e password verificata, con recupero account.
3. Segreti di distribuzione e database nell'ambiente CI/amministrativo. Configurazione pubblica client distinta per ambiente. Una libreria Auth ufficiale versione fissata è una nuova dipendenza da approvare nel relativo passo.
4. Migrazioni versionate, backup esterni, destinatari degli avvisi, dashboard per errori Auth/RPC, latenza, spazio, traffico e spesa. Limiti/budget del provider verificati secondo le voci effettivamente coperte.
5. Prova di recupero e procedura operativa per account compromesso, revoca accessi, indisponibilità e rollback client. RPO iniziale proposto fino a 24 ore con backup giornalieri, RTO da misurare nel ripristino di collaudo.

## 11. Decisioni richieste prima dell'implementazione

1. Supabase/PostgreSQL come backend, conservando il percorso locale durante il collaudo.
2. Prima versione cloud con consultazione offline e bozze persistenti, salvataggi confermati online.
3. Permessi owner/editor/viewer e calendario condiviso come stesso insieme di turni. Sigle e versioni rimangono per calendario.
4. Cataloghi omonimi di proprietari diversi distinguibili attraverso il proprietario. Nomi univoci nel catalogo posseduto.
5. Partenza con dati cloud vuoti, import JSON volontario. Backup incompatibili con i vincoli cloud segnalati in anteprima secondo la politica proposta.
6. Accesso email/password verificata, dispositivo fidato, trattamento delle copie offline e budget produzione.

Il confine di persistenza con adattatore locale e test di contratto è implementato al §12. Il successivo passo 2 prepara schema e autorizzazioni SQL al §13. Il cloud entra nel percorso dell'utente quando letture, scritture, recupero esiti e verifiche del relativo passo sono pronti e autorizzati. Le animazioni, l'editor mobile e i comportamenti già approvati restano il riferimento da preservare.

## 12. Passo 1 implementato — confine di persistenza locale

Implementazione circoscritta al passo 1 su incarico esplicito. La base Git rimane `1927688`. Il file del piano era già presente e non tracciato prima dell'intervento. Le decisioni cloud dei passi successivi conservano lo stato di proposta.

### Contratto e adattatore

`src/services/persistence.js` espone l'oggetto `persistence`, scelto una sola volta per l'intera applicazione. `src/services/local-persistence.js` implementa il contratto mediante riferimenti alle funzioni locali esistenti. La delega conserva argomenti, ritorni, errori, eccezioni, limiti delle transazioni e momento del commit. Il contratto attuale è descritto anche accanto all'export JavaScript. Le API legacy rimangono nello stesso modulo e con gli stessi nomi.

| Operazione del contratto | Implementazione locale e comportamento |
| --- | --- |
| `initializeCalendar()` | `initializeLocalCalendar()`, scelta del calendario esistente o creazione iniziale idempotente |
| `listCalendars()` | Catalogo ordinato, apertura corrente con eventuale inizializzazione del database |
| `readExistingCalendarCatalog()` | Lettura dell'anteprima, database assente restituisce `[]`, apertura senza versione, nessuna creazione/upgrade |
| `createCalendar(options)` | Creazione atomica di metadati e due snapshot, esito strutturato |
| `renameCalendar(id, name, revision)` | Controllo nome/revisione, caso invariato senza incremento, esito strutturato |
| `deleteCalendar(id, revision, options)` | Controllo ultimo calendario e sostituto, cancellazione atomica, esito strutturato |
| `loadCalendarState(id)` | Snapshot completo e revisione, `null` se assente, integrazione origine mancante già prevista |
| `saveCalendarState(id, state, revision)` | Snapshot completo, revisione ottimistica per calendario, successo dopo commit, errore/conflitto strutturato |
| `ensureCalendarOriginId(id)` | Origine persistita se mancante e restituita, revisione invariata |
| `readAllCalendarSnapshots()` | Catalogo e snapshot coerenti nella stessa transazione |
| `importCalendarSnapshots(validated)` | Copie additive atomiche, nomi/origini ricalcolati al commit, risultato con ID effettivi |

Le letture e l'importazione mantengono le proprie Promise rifiutate in caso di errore. Creazione, rinomina, cancellazione, inizializzazione e salvataggio mantengono i rispettivi risultati `ok`. `createActiveCalendarSaver` continua a tradurre gli esiti per gli editor e a incrementare lo stato della revisione solo dopo il successo. I punti di iniezione delle callback già disponibili sono conservati.

### Percorsi collegati

- `app.js` usa il contratto per avvio/catalogo, creazione, rinomina, cancellazione, recupero del calendario eliminato e refresh dopo importazione.
- `active-calendar.js` usa il contratto per bootstrap, cambio calendario, ricaricamento e salvataggio. La normalizzazione iniziale conserva il salvatore condiviso.
- `backup.js`, `backup-preview.js` e `backup-import.js` attraversano lo stesso contratto per letture coerenti, integrazione delle origini e scritture additive.
- `components/share.js` usa il contratto per catalogo, snapshot ICS e seconda lettura di controllo della revisione/origine.
- Inserimento, Modifica e Tipologie conservano le callback di salvataggio già ricevute da `app.js`, che ora terminano nel contratto. Il componente Ripristino conserva i servizi di anteprima/importazione già collegati.

La lettura IndexedDB che prima era interna a `backup-preview.js` è trasferita senza variazioni di algoritmo in `storage.js` ed esposta attraverso l'adattatore. Questo conserva il comportamento dell'anteprima con database assente o di versione precedente. L'impiego del normale `listCalendars()` avrebbe potuto creare o aggiornare il database durante l'anteprima.

### Accessi diretti residui e motivazione

| File o area | Accesso residuo | Motivo |
| --- | --- | --- |
| `src/services/storage.js` | Apertura/lettura/scrittura IndexedDB, inclusa lettura catalogo dell'anteprima | Implementazione tecnica locale. Nome database, versione, chiavi e transazioni restano quelli esistenti |
| `src/services/storage.js` | LocalStorage legacy, `loadState` e `saveState` | API pubbliche mantenute per compatibilità e recuperi legacy. Il percorso corrente dei calendari passa dall'adattatore |
| `src/services/local-persistence.js` | Import delle API di storage | Punto di collegamento fra contratto e backend locale |
| `src/app.js` | Import di `createInitialState` e `createDefaultShiftTypes` | Helper puri, privi di accessi ai dati persistiti |
| `src/services/backup-preview.js` | Import di `suggestImportedCalendarName` | Regola pura per i nomi già condivisa con l'importazione locale, senza I/O |
| `src/app.js` | LocalStorage della preferenza tema | Preferenza di interfaccia del dispositivo, estranea ai dati dei calendari |
| `src/services/calendar-preferences.js` | LocalStorage dell'ultimo calendario attivo | Preferenza di apertura del dispositivo, conservata nel servizio dedicato |
| Test di basso livello e fixture | API storage e IndexedDB simulato diretti | Verificano primitive, errori, upgrade e compatibilità o preparano i dati per le integrazioni. I nuovi test di contratto esercitano l'adattatore attraverso il confine applicativo |

Il test del confine controlla gli import applicativi di `storage.js` e ammette soltanto i tre helper puri fuori dall'adattatore. Verifica inoltre che gli accessi IndexedDB nel codice applicativo restino confinati a `storage.js`.

### Verifiche e distribuzione

Aggiunto `tests/persistence-contract.test.mjs` con 17 casi per bootstrap esistente/vuoto, anteprima senza scritture o upgrade, commit sospeso, revisioni obsolete e riallineamento, rollback di salvataggio/cancellazione/importazione, normalizzazione iniziale riuscita/fallita, regole del catalogo, importazione additiva con catalogo cambiato, origini e round trip JSON/ICS, indisponibilità e API legacy. Il controllo del confine impedisce reintroduzioni accidentali di accessi diretti ai dati dei calendari.

I test usano il database IndexedDB simulato già presente nel repository. Le prove degli editor, del Ripristino e della finestra ICS nella suite esistente attraversano i servizi applicativi collegati al nuovo contratto. Le prove reali di browser, IndexedDB, smartphone e PWA richiedono conferma distinta.

Esiti effettivi, **17 test di contratto superati**. Suite completa con **714 superati, 0 falliti, 0 cancellati e 0 saltati**, uscita 0. Superati **58 controlli sintattici JS/MJS**. Controllo del diff con gestione CRLF positivo, con verifica separata dei nuovi file non tracciati. Gli avvisi Git di futura conversione LF → CRLF sono coerenti con la configurazione della copia di lavoro. Nessun browser o server dell'app avviato. Gli esiti reali precedenti conservano il loro perimetro.

Cache aggiornata a `turni-gloria-v47`, 35 risorse, con i due nuovi moduli nel precache. Strategia cache-first e attivazione differita esistenti. I riferimenti v46 nelle sezioni iniziali e nella specifica motion restano dati storici del rispettivo intervento.

File applicativi modificati `src/app.js`, `src/components/share.js`, `src/services/active-calendar.js`, `src/services/backup.js`, `src/services/backup-preview.js`, `src/services/backup-import.js`, `src/services/storage.js`, `sw.js`. Nuovi moduli `src/services/persistence.js` e `src/services/local-persistence.js`. Test aggiunto `tests/persistence-contract.test.mjs` e aspettative aggiornate in `tests/service-worker.test.mjs`. Documentazione aggiornata in questo piano, `AGENTS.md`, Design System e riferimento di cache corrente nella specifica motion.

### Prova manuale residua

**Esito manuale v47 comunicato dall'utente.** Nell'uso normale non sono stati riscontrati problemi. L'esito riguarda l'uso riferito e non certifica le prove specifiche elencate sotto, comprese concorrenza fra schede, errori/rollback, UID ICS, accessibilità, offline e PWA installata, finché confermate esplicitamente.

1. Completare il normale aggiornamento a v47 e riaprire i dati già presenti. Attesi catalogo, calendario attivo, turni, tipologie e preferenze conservati. Ripetere l'apertura offline dopo il caricamento del shell.
2. Creare e rinominare un calendario, cambiare calendario e tornare al precedente. Attesi nomi, revisioni e dati isolati. Tentare un nome duplicato e l'eliminazione dell'ultimo calendario con dati di prova. Attese protezioni esistenti.
3. Inserire un turno giornaliero e un notturno, modificare e annullare una proposta, creare una versione di una tipologia usata. Attesi bozza, conferme, storico, focus e motion già approvati.
4. Da due schede sullo stesso calendario, salvare nella prima e tentare il salvataggio di una proposta nella seconda. Attesi conflitto, proposta conservata e riallineamento esplicito.
5. Esportare JSON e ICS, verificare gli UID ICS dopo una rinomina, importare il JSON come copia. Attesi importazione additiva, rinomine effettive, origine distinta per una copia nello stesso archivio e calendario attivo invariato. Un ripristino su archivio separato conserva l'origine quando non collide.
6. Provare PWA installata, sospensione/ripresa e aggiornamento con bozza aperta e più istanze. Le verifiche specifiche delle fasi precedenti mantengono il proprio stato fino a conferma.

Non sono emersi cambiamenti funzionali necessari durante il collegamento. I due errori iniziali nei nuovi test riguardavano la chiave del guasto simulato e la costruzione del percorso Windows per il controllo degli import. Entrambi sono stati corretti nei fixture prima della validazione finale.

## 13. Passo 2 — migrazioni e autorizzazioni SQL

Preparati tre file versionati in `supabase/migrations`, schema/vincoli, RLS/privilegi e lettura coerente dello snapshot. Sette tabelle per profili, calendari, membri, tipologie, turni, inviti e ricevute. Le migrazioni sono destinate a un progetto nuovo e dedicato. La lettura dello snapshot è una funzione SQL SECURITY INVOKER. Gli helper di autorizzazione sono privati, con identità da `auth.uid()`, proprietario `postgres` e search path fissato. Le scritture dirette client rimangono negate anche a proprietario ed editor, in attesa delle RPC atomiche del passo 4.

Applicazione, adattatore IndexedDB e cache v47/35 risorse conservano il proprio stato. L'incarico modifica esclusivamente file SQL, strumenti di test isolati e documentazione. Le modifiche locali dei passi precedenti sono preservate. Nessun progetto remoto configurato e nessuna credenziale introdotta.

**Verifiche SQL locali eseguite.** Assenti server PostgreSQL, `psql`, Docker e CLI Supabase sul PC. Impiegati PGlite 0.6.4 e dati ICU 0.1.1 da una cartella temporanea esterna al repository. Il motore dichiara PostgreSQL 19.0 WebAssembly. Applicate le tre migrazioni e superati 334 assert SQL, suddivisi in 257 RLS/privilegi, 53 vincoli e 24 snapshot. Superati anche 16 confronti nomi e 16 confronti sigle con JavaScript, per 366 controlli complessivi. Fixture sintetiche annullate con rollback. Il supporto locale per Auth è minimo e non verifica token o servizi Supabase.

I test coprono proprietario, editor, lettore, estraneo, anonimo e identità mancante, lettura di membri/profili senza ricorsione, digest esclusi dai grant per colonna, INSERT/UPDATE/DELETE/TRUNCATE negati, blocco RLS anche con DML temporaneamente concesso, revoca di appartenenza e search path ostile. Lo schema della tabella ricevute prepara l'idempotenza, la cui scrittura atomica rimane nel passo 4.

**Decisioni da confermare prima dei passi successivi.** Un solo proprietario e ruoli editor/viewer. Nomi e origini univoci nel catalogo attivo del proprietario, con omonimi fra proprietari diversi. Visibilità dei profili ai collaboratori, inviti al proprietario e ricevute minime al loro autore. Vincoli cloud su tipologie complete e riferimenti validi, tempi civili al minuto, politica di tombstone/ricevute e trattamento degli inviti scaduti. La collation ICU candidata deve superare anche i confronti del progetto reale prima del collegamento. Restano aperti gestione dei backup incompatibili, trasferimento proprietà e cancellazione account.

Il [README SQL](../supabase/README.md) riporta i file, i comandi ripetibili, le decisioni e la procedura Supabase reale. Restano aperte applicazione sul PostgreSQL del progetto, ICU effettiva, ruoli/grant ereditati, Auth/JWT/Data API, esclusione dello schema privato dagli schemi esposti, prestazioni e prove multiconnessione. Nessuna suite applicativa avviata per questo incarico SQL. Il precedente esito dei 714 test appartiene al passo 1.

## 14. Applicazione e collaudo del passo 2 sul progetto di sviluppo

Le tre migrazioni sono state successivamente applicate, su incarico esplicito, al progetto `duksuhxqrdbzqojnbjku`. Push remoto riuscito con uscita 0, dopo verifica delle sole tre migrazioni previste al prompt. Cronologia locale/remota allineata mediante `supabase migration list --remote`. Questi esiti aggiornano lo stato dell'applicazione delle migrazioni rimasto aperto al §13.

Il collaudo successivo tramite Auth e Data API reali è terminato con uscita 0 e **253 controlli superati**. PostgreSQL remoto 17.12, UTF-8. Quattro account sintetici creati con Auth Admin e utilizzati attraverso password grant e JWT del ruolo ordinario `authenticated`. Le prove dei permessi coprono proprietario, editor, lettore, estraneo e anonimo senza utilizzare il ruolo amministrativo come prova di autorizzazione. L'amministratore serve soltanto per fixture, metadati, confronto ICU e pulizia.

Verificati RLS sulle sette tabelle, perimetri di lettura, POST/PATCH/DELETE negati, colonne riservate, esclusione degli schemi privato/Auth dalla Data API, helper privato non esposto e lettura dello snapshot. Superati 32 confronti Unicode del server con JavaScript e 19 letture di snapshot durante due aggiornamenti atomici delle fixture. Il numero di letture sovrapposte, e quindi il conteggio complessivo, può variare tra esecuzioni.

Osservati logout con refresh rifiutato e access token ancora accettato dalla Data API fino alla scadenza, e revoca di appartenenza immediatamente efficace con lo stesso JWT editor. Nessuna scadenza naturale di JWT dichiarata verificata. I 366 controlli PGlite e i controlli API remoti coprono insiemi distinti. Le 334 asserzioni SQL non sono state integralmente rieseguite sul server per questo incarico. Prestazioni e verifiche multiconnessione più ampie restano aperte.

Il solo runner è stato adattato al fatto che la modalità CLI `--read-only` usa un ruolo tecnico distinto senza permesso EXECUTE sul normalizzatore privato. Migrazioni e grant conservati. La versione finale è in `supabase/tests/run-api.mjs`. Quattro account e tutti i dati sintetici della prova sono stati rimossi e l'assenza verificata. Nessuna credenziale o JWT scritto nei file o nei risultati condivisi. Nessuna configurazione manuale necessaria. Applicazione ancora su IndexedDB, cache v47, fasi successive non avviate. Matrice degli esiti e procedura nel [README](../supabase/README.md#applicazione-e-collaudo-authdata-api-reale).

## 15. Decisioni approvate e limitazione delle colonne dei profili

Su incarico successivo sono approvate queste decisioni di prodotto:

1. Nomi dei calendari univoci per proprietario nel catalogo attivo, con proprietario distinguibile nei futuri elenchi cloud.
2. Profili condivisi limitati a `user_id` e `display_name`, mantenendo la policy RLS sulle righe. Le stesse colonne sono sufficienti per la lettura corrente del proprio profilo.
3. Import cloud inizialmente rigoroso, con classificazione delle incompatibilità e nessuna correzione semantica implicita. Il percorso locale conserva il formato e il comportamento attuali.
4. Tombstone e ricevute minime. Contratto di cancellazione, conservazione e trattamento dei riferimenti da precisare prima di introdurre pulizia fisica dei calendari.

Il presente intervento implementa soltanto la decisione sui grant dei profili. Nuova migrazione `20261222000400_profile_columns.sql`; le tre migrazioni applicate rimangono invariate. Revocati SELECT di tabella e SELECT di colonna residui da PUBLIC e ruoli API; concesse a `authenticated` soltanto le due colonne approvate. RLS e helper conservati. Il controllo finale della migrazione usa privilegi effettivi, inclusi quelli ereditati. Un eventuale accesso più ampio proveniente da altri ruoli annulla la transazione, senza modificare automaticamente ruoli condivisi.

Il precontrollo remoto ha rilevato il SELECT di tabella per `authenticated`, nessun grant di colonna aggiuntivo, nessun SELECT a PUBLIC e nessuna appartenenza ereditata dei ruoli API. Localmente superati 395 controlli SQL/confronti su PGlite, inclusi 8 controlli delle protezioni della nuova migrazione e 21 regressioni SQL sui profili. Superati 61 controlli sintattici JS/MJS e controllo del diff. Il dry-run sul riferimento autorizzato ha elencato soltanto `20261222000400_profile_columns.sql`, con uscita 0. Il push ha proposto la stessa sola migrazione, applicata con uscita 0. La cronologia locale/remota è allineata su quattro versioni.

Dopo il push, verificati SELECT di tabella assente e grant delle sole due colonne per `authenticated`, nessun SELECT per PUBLIC/anon/service_role e policy RLS originale identica. I tre file SQL precedenti sono rimasti invariati, con controllo SHA-256. Superati 275 controlli Data API reali con JWT ordinari e 21 regressioni SQL mirate anche sul PostgreSQL remoto 17.12. Il numero API comprende 10 letture sovrapposte ad aggiornamenti delle fixture e può variare fra esecuzioni. Le fixture SQL sono state annullate con rollback e ne è stata verificata l'assenza. Quattro account e tutti i dati sintetici API sono stati rimossi e l'assenza verificata. Nessuna differenza inattesa emersa.

Le regressioni comprendono ID/nome propri e dei collaboratori, timestamp e SELECT star negati, estraneo/anonimo esclusi, revoca dell'ultima relazione e conservazione dell'accesso attraverso una seconda relazione. Il runner Data API usa JWT ordinari e rimuove soltanto account e dati sintetici della prova, verificandone l'assenza. Nessun adattatore cloud, import cloud o contratto di pulizia fisica implementato. La pulizia delle fixture rimane un'operazione amministrativa circoscritta al collaudo.

## 16. Primo adattatore cloud di sola lettura, isolato

Questo intervento realizza soltanto il nucleo di lettura del passo 3. `src/services/cloud-read-adapter.js` esporta `createCloudReadAdapter()`, senza registrarlo in `persistence.js`, importarlo dall'app o aggiungerlo al precache. IndexedDB, API legacy, editor, backup locali e cache **v47/35 risorse** restano invariati. Nessuna UI Auth, selezione del provider, scrittura cloud, sincronizzazione o cache offline è introdotta. Le sezioni precedenti descrivono gli esiti storici dei rispettivi incarichi.

### Catalogo e snapshot

Nuova migrazione **20261222000500_calendar_catalog.sql**, senza modificare le quattro già applicate. `public.read_calendar_catalog()` restituisce un array JSON scalare in una sola istruzione SQL STABLE, con SECURITY INVOKER e search path vuoto. Le RLS e i privilegi per colonna esistenti continuano ad applicarsi. EXECUTE soltanto ad `authenticated`, non a PUBLIC, anon o service_role. Il risultato scalare evita il troncamento del catalogo al limite di righe della Data API; non sostituisce la futura verifica di dimensioni e prestazioni.

Ogni voce espone esattamente `id`, `name`, `ownerId`, `ownerDisplayName`, `role` (`owner`, `editor`, `viewer`) e `revision`. Proprietà e ruolo derivano dal database, non dal client. Calendario, relazione e nome del proprietario provengono dallo stesso snapshot SQL. Il proprietario è un'identità distinta dal nome: calendari omonimi, anche con proprietari aventi lo stesso nome visualizzato, restano voci separate identificate dagli UUID. La futura UI dovrà mantenere visibile tale distinzione; non usare il nome come chiave. Se manca il profilo, il calendario rimane leggibile con `ownerDisplayName: null`, senza inventare un nome o recuperare email. Il fallback futuro deve usare l'ID del proprietario.

`loadCalendarState(id)` chiama esclusivamente la RPC esistente `read_calendar_snapshot(calendar)`. Il payload interno conserva `{ calendar, revision, shifts, shiftTypes }`, con origine ICS, tipi storici, ordine e notturni. L'adattatore valida le risposte prima di consegnarle. Catalogo e snapshot sono due richieste indipendenti: ciascuna è coerente singolarmente; una revisione può cambiare fra le due. Nessuna lettura esegue normalizzazione, creazione o backfill cloud.

### Contratto sperimentale di sola lettura

La factory riceve origine HTTPS, **chiave pubblicabile** e opzionalmente trasporto `fetch`/timeout. Nessun SDK o nuova dipendenza. Questo primo contratto supporta le chiavi `sb_publishable_`, non quelle legacy. Il token utente resta solo in memoria; `setSession({ accessToken, userId? })` lo verifica tramite Auth `/user`, richiede ruolo `authenticated` e ricava l'identità dal server. `userId`, quando fornito, è soltanto un controllo di corrispondenza. Il client non riceve chiavi amministrative. La creazione/configurazione di una sessione Auth resta responsabilità del futuro servizio di accesso; refresh e persistenza delle sessioni non sono implementati qui.

Operazioni pubbliche: `setSession`, `getContext`, `invalidate`, `isCurrent`, `listCalendars`, `loadCalendarState`. Nessun metodo di scrittura. È un sottoinsieme sperimentale isolato, **non un sostituto completo del provider locale**: le letture locali mantengono le API e gli errori precedenti, mentre il cloud restituisce risultati espliciti.

- Successo: `{ ok: true, backend: 'supabase', context: { userId, generation }, data }`.
- Errore: `{ ok: false, backend: 'supabase', code, retryable }`, senza dati, token, corpo server o dettagli di trasporto.
- Logout: `setSession(null)` invalida subito richieste/identità e restituisce successo con `context: null, data: null`.
- Configurazione non valida: eccezione `TypeError` alla costruzione, prima di qualsiasi richiesta.

| Caso | Esito e comportamento del chiamante futuro |
| --- | --- |
| Nessuna sessione | `session-required`, nessuna richiesta dati |
| Verifica Auth in corso | `session-pending`, nessuna lettura sotto un'identità non verificata |
| Token rifiutato, identità discordante o ruolo privilegiato | `session-invalid`; svuotare la presentazione e fornire una nuova sessione verificabile |
| Catalogo senza calendari accessibili | Successo con `[]` |
| UUID non valido | `invalid-calendar-id`, nessuna RPC |
| Calendario inesistente, eliminato o non più accessibile | Successo snapshot con `data: null`; il catalogo omette la voce. Non distinguere assenza e revoca in modo che riveli calendari altrui |
| Revoca nota al chiamante | `invalidate()` annulla le richieste e invalida risultati già consegnati; eliminare subito la relativa presentazione. Nuove letture applicano RLS con lo stesso JWT |
| Cambio account, logout, nuovo token o richiesta superata | Risposte pendenti superate restituiscono `stale-request` senza `data`, anche se il trasporto ignora AbortController |
| HTTP 403 | `forbidden`, senza fallback a privilegi diversi |
| Errore di rete o timeout | `network-error`, `retryable: true`; nessun fallback IndexedDB o risultato offline |
| Risposta JSON/dati non validi | `invalid-response`; non pubblicare risultati parziali |
| Altri HTTP | `request-failed`, ritentabile soltanto per 429 o 5xx |

`setSession` invalida sincronicamente l'identità precedente prima di attendere Auth. Il contatore di contesto distingue anche A → B → A. Verifiche dopo fetch, parsing e conclusione impediscono che una risposta obsoleta ripristini la vecchia sessione o i suoi dati. Le richieste più recenti prevalgono separatamente nelle corsie catalogo e snapshot; caricare un altro calendario sostituisce lo snapshot pendente. Nessun ritentativo automatico. Il timeout tecnico predefinito è 25 secondi.

Un risultato già consegnato non può essere ritirato dalla memoria del chiamante. Il consumatore futuro deve verificare **`adapter.isCurrent(result)` immediatamente prima di pubblicarlo**, cancellare la presentazione al cambio sessione e non conservare risultati fra istanze dell'adattatore. `invalidate()` conserva la sessione verificata ma cambia generazione, per aggiornamenti o revoche note. Non è stato introdotto un listener Realtime: una revoca non ancora notificata è rilevata dalle nuove letture RLS, non da una promessa di cancellazione retroattiva dei dati già visti.

### Nessuna cache offline in questa fase

Nessun dato cloud è scritto in IndexedDB, localStorage, sessionStorage o Cache Storage; l'adattatore non trattiene cataloghi/snapshot fra richieste. HTTP usa `cache: 'no-store'`, credenziali cookie escluse e redirect rifiutati. Il Service Worker attuale ignora origini esterne e richieste POST e conserva la propria whitelist di risorse. Non viene modificato né aggiornato.

Prima del futuro passo 5 servono un archivio cloud separato da quello locale e chiavi **progetto/origine + userId + calendarId**, con revisione e dati atomici. Cambio account/logout devono invalidare prima le richieste, cancellare presentazione e copie private del contesto uscente e impedire scritture tardive nella cache. Una revoca nota deve eliminare la copia del calendario; la rilettura online deve verificare il diritto prima di ripubblicarla. Auth/Data API devono restare esclusi da cache HTTP/Service Worker. Accesso offline a dati già autorizzati, scadenza dell'autorizzazione, bozze e cancellazione dopo un logout offline richiedono un contratto esplicito: una revoca remota non è rilevabile senza rete. Nessuna promessa di tale comportamento è fatta da questo adattatore.

### Validazione

Dry-run e conferma del push sul solo riferimento `duksuhxqrdbzqojnbjku` hanno elencato soltanto la quinta migrazione. Applicata con uscita 0; cronologia locale/remota allineata su cinque versioni. Verificati invoker, search path e privilegi EXECUTE effettivi sul PostgreSQL remoto 17.12. I quattro file applicati precedentemente sono invariati, controllati con SHA-256.

Localmente superati **408 controlli SQL/confronti PGlite**, comprendenti 13 nuove asserzioni di catalogo, senza dati persistenti. I test JavaScript mirati comprendono contratto, risposte malformate, omonimi anche con lo stesso nome visualizzato, notte e storico, assenza di accesso, timeout, errori di rete/corpo, corse di verifica Auth, logout, revoca esplicita, account A → B → A, letture sostituite e risposta precedente trattenuta durante il cambio account. Risultati conclusivi e conteggi nel README SQL.

Su Supabase reale superati **307 controlli Auth/Data API**, incluse 10 letture durante aggiornamenti atomici delle fixture; il conteggio può variare con la sovrapposizione. Il nuovo adattatore è stato eseguito con chiave pubblicabile e JWT ordinari per proprietario, editor, lettore ed estraneo. Verificati omonimi di proprietari diversi, revoca con lo stesso JWT, snapshot assente/inaccessibile, API anonima negata e cambio account: una vera risposta Data API del primo account è stata trattenuta dal trasporto di test e rilasciata solo dopo la verifica Auth del secondo, senza consegnare dati obsoleti. È una prova tecnica controllata, non una prova grafica o un cambio account nella UI, che ancora non esiste.

L'amministratore del runner serve esclusivamente per fixture, metadati e pulizia. Rimossi quattro utenti sintetici, verificati Auth 404 e zero righe residue nelle sette tabelle. Nessuna chiave, password o JWT scritto nei file o nei risultati condivisi. Nessun difetto delle migrazioni applicate ha richiesto correzioni.

Restano da verificare integrazione futura Auth/UI, refresh/scadenza naturale, avvio Android e PWA installata, rete reale intermittente, prestazioni con cataloghi grandi e comportamento browser. Nessun browser/server dell'app avviato. L'intero passo 3 non è dichiarato concluso; scritture, import e cache cloud restano fuori perimetro.

## 17. Auth REST e composizione del provider (checkpoint locale)

Tre moduli isolati, non importati dall'app e non aggiunti alla precache: `cloud-auth-transport.js`, `cloud-auth-session.js`, `cloud-session-provider.js`. Nessuna dipendenza aggiuntiva, migrazione, modifica al Service Worker o persistenza delle credenziali. Il trasporto usa HTTPS, chiave pubblicabile, Auth REST password/refresh/user/logout locale, no-store, redirect error e cookie esclusi. Timeout predefinito 25 s; Promise.race conclude l'attesa anche se fetch o parsing ignorano AbortSignal. Non garantisce l'annullamento dell'operazione sul server.

La sessione verifica identità UUID, ruolo authenticated, coerenza dell'utente, scadenza e presenza di email_confirmed_at interpretabile come data nella risposta /user. Login e refresh non pubblicano token nel contesto; getVerifiedAccess è un'interfaccia interna di composizione. Generazione e cancellazione impediscono la pubblicazione tardiva. Refresh concorrenti condividono la promessa; il contesto precedente è invalidato. Solo errori ritentabili del trasporto di refresh conservano la credenziale precedente per un tentativo esplicito, mai automatico; la rotazione potrebbe essere già avvenuta sul server. Dopo una rotazione riuscita ma verifica fallita non si riutilizza la vecchia credenziale. Logout invalida subito lo stato locale e tenta la revoca remota con il token disponibile, anche durante refresh; la revoca non è garantita se il token è scaduto, assente o la rete fallisce. Un access token JWT già emesso può restare valido fino a scadenza.

Il provider compone Auth e lettore senza cambiare il contratto del lettore: mantiene intenzionalmente la seconda verifica /user. Refresh durante login restituisce session-pending senza invalidare il login. Gli errori Auth di login/refresh sono normalizzati con backend supabase; logout conserva remoteRevoked/localCleared ove presenti. Il consumatore deve verificare isCurrent(result) prima della pubblicazione e svuotare la UI quando cambia contesto. Nessun refresh automatico, registrazione, recupero password, sessione persistente, cache offline o UI in questa fase.

### Evidenza locale e gate remoto

Il 23/12/2026 l'utente ha eseguito node --test: 779 test superati, zero fallimenti, 52329.0368 ms. Sono inclusi 32 test nei cinque file cloud Auth/provider introdotti dopo il checkpoint precedente: transport (6), session (11), provider (7), auth-hardening (6), provider-hardening (2). I sei test hardening inizialmente fallivano e sono poi passati. Questi test usano trasporti simulati; non sono evidenza di revoca o rotazione reale.

Riferimenti commit: 2b335b5, e306a6e, 7b3fe7d, a79ae8e, 31487ce, 6aee632, 1ae574e, db3c8d2. Prima dell'integrazione UI verificare su turni-dev con utenti sintetici: login confermato/non confermato, refresh reale, logout e revoca del refresh token, cambio account, letture catalogo/snapshot e pulizia fixture. Non assumere revoca immediata dei JWT né riutilizzabilità del refresh token dopo un esito di rete incerto. Restano da verificare scadenza naturale, rete reale, browser/PWA e prestazioni della doppia verifica. Nessun test remoto nuovo eseguito a questo checkpoint.

### Aggiornamento collaudo remoto del 23/12/2026

Esecuzione riferita dall'utente con CLI 3.8.0 sul progetto turni-dev (duksuhxqrdbzqojnbjku): cinque migrazioni allineate, regressione locale 779/779 (53057.3456 ms), runner run-api.mjs concluso con result passed, 320 controlli, cleanupComplete true e quattro account sintetici. PostgreSQL 17.12 UTF8, 32 confronti Unicode, 10 letture durante aggiornamenti concorrenti. Access token dopo logout: HTTP 200, coerente con validità residua del JWT; il controllo di revoca refresh è passato. Runner esteso al provider nel commit c2d9828.

Collaudo manuale separato con account sintetico non confermato: loginOk false, loginCode request-failed, contextAbsent true, catalogOk false, catalogCode session-required. Il risultato dimostra il rifiuto dell'accesso, non identifica autonomamente la causa HTTP precisa. L'utente ha confermato l'eliminazione dell'account dal pannello Auth; non è stata eseguita una verifica SQL indipendente dei residui di questo quinto account. Variabili d'ambiente temporanee rimosse. Nessuna nuova migrazione o modifica alle impostazioni Auth. Restano scadenza naturale JWT, comportamento browser/PWA, rete intermittente e prestazioni. Il collaudo non certifica ancora l'integrazione UI, le scritture o la cache cloud.

## 18. Integrazione applicativa in sola lettura e hardening (24/12/2026)

Questo checkpoint aggiorna lo stato storico delle sezioni 16–17: i moduli cloud sono ora collegati all'applicazione e inclusi nella precache statica. L'avvio resta locale; la UI di autenticazione non è ancora disponibile. Il progetto di sviluppo è turni-dev, configurato con URL HTTPS e chiave pubblicabile client. Nessuna nuova dipendenza, migrazione, modifica ai grant o persistenza dei token.

### Architettura e contratto

- application-cloud compone il provider; application-context identifica backend, utente, generazione e contesto del calendario. persistence-router mantiene un'interfaccia stabile e separa local-persistence da cloud-persistence. Nessun fallback implicito verso il locale.
- Tutti i ruoli cloud (owner, editor, viewer) sono temporaneamente in sola lettura. Il router nega le mutazioni; la presentazione nasconde i relativi comandi. I permessi definitivi di scrittura saranno introdotti nel passo 4, con enforcement server.
- context-transition, context-data e context-publication separano sospensione, pulizia, caricamento, validazione e pubblicazione. Le risposte obsolete vengono scartate mediante controlli di generazione e contesto. Un catalogo cloud vuoto è valido; non viene creato un calendario locale come fallback. Le preferenze locali non vengono aggiornate dal cloud.
- authentication-lifecycle coordina login, refresh, logout e scadenza. session-scheduler tenta il rinnovo 60 s prima della scadenza, ricontrolla al ritorno in visibilità e ritenta gli errori esplicitamente retryable a intervalli di 1 s entro la scadenza originaria. Non garantisce recupero dopo rotazione remota dall'esito incerto.
- Il logout durante refresh invalida il contesto, tenta la revoca e attende la conclusione del rinnovo prima di tornare al locale. Il risultato tardivo non deve essere pubblicato. La scadenza durante una lettura cloud invalida il contesto e pulisce la presentazione; una transazione locale pendente non viene interrotta. Il JWT già emesso può restare valido fino alla propria scadenza.
- PWA: checkpoint v57, 49 risorse statiche; nessuna cache di snapshot cloud o credenziali.

### Evidenza dei test

Esecuzioni di node --test riferite dall'utente, non eseguite dall'assistente:

| Checkpoint | Superati | Falliti |
| --- | ---: | ---: |
| Provider e collaudo remoto precedente | 779 | 0 |
| Scheduler e recupero sessione | 859 | 0 |
| Logout concorrente e scadenza durante operazioni | 862 | 0 |
| Integrazione congiunta | 865 | 0 |

Ultima durata: 52626.123 ms. I tre test in tests/cloud-lifecycle-integration.test.mjs (commit 0775ad5) compongono provider reale, router, contesto, coordinatore, lifecycle, scheduler, caricamento e pubblicazione; simulano rete, orologio, persistenza locale e hook di presentazione. Coprono login con catalogo cloud vuoto, rifiuto scritture, ritorno al locale, logout durante refresh schedulato e scadenza durante lettura catalogo. Non costituiscono prova di rendering DOM, snapshot cloud non vuoti o revoca remota reale durante refresh. Riferimenti hardening: 39edbcf, 52754fc, 62d692d, 4947cc6, c5230f6.

I 320 controlli Auth/Data API reali della sezione 17 restano l'ultimo collaudo remoto registrato; non sono stati rieseguiti per questo checkpoint.

### Gate residui e prossimo passo

Hardening verificato nei percorsi automatici esercitati, non certificazione completa della concorrenza o dell'interfaccia. Prima dell'approvazione definitiva verificare logout ripetuto e durante pubblicazione, scadenza con dialog aperto, ripartenza dello scheduler dopo cancellazione, invalidazione durante letture di snapshot non vuoti, recupero da errori di rete e comportamento reale su PC/Android/PWA installata. Verificare che nessuna presentazione privata rimanga accessibile e che esista un percorso di recupero fuori dall'interfaccia sospesa.

Prossimo intervento: UI di autenticazione mobile-first conforme a docs/design-system.md e docs/motion-specification.md, con stati di accesso, attesa, errore, scadenza e ritorno esplicito al locale. Nessuna scrittura cloud, registrazione, recupero password o cache offline è approvata da questo checkpoint. Le scritture future devono rispettare ruoli, revisioni, atomicità e ricevute idempotenti già specificati.

### Interfaccia Account — checkpoint v60

Controller `src/components/account.js`, separato dalla persistenza e collegato al lifecycle esistente. Superficie esterna alla regione calendario inert, accesso email/password, ritorno locale, sessione attiva, password azzerata e nascosta dopo ogni tentativo, focus e stato accessibile. Nessun provider OAuth ancora attivo. Cache v60, 50 risorse statiche; nessuna credenziale aggiunta al precache. Regressione v59: 865/865 riferiti dall'utente. Test dedicati v60 predisposti, esecuzione e collaudo reale pendenti. Ruoli cloud ancora in sola lettura. Registrazione, recupero password e OAuth restano successivi.

### Account v61 — provider differiti

Google e Apple soltanto: pulsanti disabilitati, nessun OAuth attivo, nessuna configurazione Microsoft. Registrazione email/password tramite endpoint signup, senza installare eventuali token restituiti e senza cambiare contesto calendario. Conferma email e impostazioni Supabase da verificare sul progetto remoto. Recupero password non attivo: richiede callback sicuro e flusso di aggiornamento password; non inviare link non gestibili. OAuth e recupero non bloccano lo sviluppo delle scritture cloud. v60: 871/871 test superati dall'utente. v61: verifiche pendenti.

### Verifica Account v61

Regressione riferita dall'utente: 871/871, zero fallimenti. Aggiunti cinque casi mirati alla registrazione (trasporto, input, errori sanitizzati, doppio invio, validazione form). Esecuzione pendente. Prima di abilitare il recupero occorre definire callback PKCE o token hash monouso, URL consentiti, gestione sessione di recupero isolata e aggiornamento password; non usare token in cache o log. Google e Apple differiti. Collaudo reale: verificare conferma email, login, logout, tema, tastiera, focus, reduced motion e PWA installata. Non dichiarare completato il recupero o il collaudo senza esito.

## 19. Recupero password — coordinamento dell'invio PKCE

Microintervento implementato a partire dal branch `5.-feature/sviluppo-cloud`, HEAD `121d4557b1f4363380c22101f1ecbf217a158506`, copia di lavoro inizialmente pulita. Il codice locale comprende già generazione/store PKCE (`recovery-pkce.js`), consumo del callback (`recovery-callback.js`), sessione temporanea (`recovery-session.js`) e metodi REST dedicati nel trasporto Auth. Questi moduli restano separati dalla UI di recupero. Il checkpoint Account v61 sopra è storico e non certifica l'esecuzione dei test aggiunti successivamente.

**Contratto mancante affrontato qui:** coordinare esclusivamente generazione, salvataggio del verifier e richiesta del link, così che un tentativo annullato o obsoleto non installi o cancelli lo stato di un tentativo successivo. Nuovo `src/services/recovery-request.js`, non importato dall'app e non aggiunto alla precache. Nessuna modifica a persistenza dei calendari, sessione applicativa, UI, callback o pulizia dei token tardivi esistente. Nessuna nuova dipendenza, migrazione o richiesta remota eseguita per questo incarico.

### Contratto implementato

`createRecoveryRequest({ transport, verifierStore, createPkce? })` richiede il trasporto Auth e lo store del verifier esistenti, iniettati esplicitamente; non crea uno storage. Espone soltanto `request(email, redirectTo, signal?)` e `invalidate()`. Usare un solo coordinatore per store. `createPkce` usa normalmente la generazione S256 già implementata; l'iniezione permette test controllati senza modificare il profilo PKCE.

- Input non valido, redirect non HTTPS/con credenziali/query/hash o signal già annullato: nessuna generazione, scrittura o richiesta; verifier precedente conservato.
- Un solo invio pendente: il secondo restituisce `busy`, senza sostituire il verifier né inviare un'altra email.
- All'inizio di un nuovo tentativo accettato si cancella il verifier precedente. Si genera la nuova coppia e si salva il verifier **prima** dell'invio, affinché sia disponibile anche aprendo subito il link ricevuto.
- Soltanto un invio accettato dal trasporto restituisce `{ ok: true }` e conserva il verifier per il callback monouso e la TTL esistenti. Non si verifica l'esistenza dell'account e non si restituiscono email, verifier, challenge, token o corpi server.
- Errore di generazione: `pkce-unavailable`. Errore di storage: `recovery-storage-failed`; nessun invio se manca il salvataggio. Gli errori del trasporto sono normalizzati nella whitelist esistente; eccezioni di invio diventano `network-error`, ritentabile. Nessun ritentativo automatico: ogni nuovo tentativo genera un nuovo verifier.
- Su errore o annullamento si elimina il verifier del tentativo corrente. `invalidate()` incrementa la generazione, libera il tentativo, cancella il verifier e annulla il trasporto; restituisce `{ ok: true }` oppure l'errore sanitizzato di storage. La richiesta annullata termina con `aborted` (o `recovery-storage-failed` se la pulizia fallisce) senza attendere la cooperazione di generazione/trasporto.
- Il proprietario futuro del flusso deve chiamare `invalidate()` all'uscita o al cambio account/contesto, anche dopo un invio già concluso. Il signal dell'invio viene invece scollegato al termine: un suo annullamento tardivo non cancella il verifier già consegnato al flusso callback.
- Tutte le continuazioni asincrone controllano identità e generazione del tentativo. Una generazione PKCE tardiva non può salvare il vecchio verifier; successo, errore o eccezione tardivi dell'invio non possono cancellare quello del nuovo tentativo. I risultati contengono solo esito/codice/ritentabilità.

Il coordinatore non acquisisce sessioni, non scambia codici e non aggiorna password. Isolamento della sessione temporanea, invalidazione e revoca delle credenziali tardive nei moduli esistenti restano invariati. Nessun accesso a token amministrativi. La chiusura locale non può annullare una mail già inviata dal server: link di tentativi annullati/sostituiti possono arrivare e risultare inutilizzabili. Un errore ambiguo richiede un nuovo invio esplicito, non il riuso del verifier.

### Test e limiti

Nuovo `tests/recovery-request.test.mjs`, **12 casi predisposti**: ordine salvataggio/invio e risultati privi di credenziali, input/preannullamento, doppio invio, errori sanitizzati, generazione non disponibile, storage non disponibile, invalidazione durante generazione, successi/errori/eccezioni tardivi, abort durante invio, signal scollegato al termine, errore di pulizia e nuovo verifier dopo un tentativo fallito.

**Esito della suite comunicato dall'utente:** 956 test, 956 superati, 0 falliti, 0 cancellati, 0 saltati, 0 todo; durata 53037.0448 ms. Esecuzione a cura dell'utente, non dell'assistente. Il riepilogo non costituisce un collaudo del recupero reale e non attesta un'esecuzione separata dei soli test mirati. Nessun test, controllo sintattico, server o browser eseguito dall'assistente per questo microintervento. Comandi PowerShell conservati per ripetere le verifiche in `C:\Turni\Turni`:

Test mirati, inclusa regressione dei servizi di recupero già presenti:

```powershell
& 'C:\Program Files\nodejs\node.exe' --test --test-timeout=10000 tests/recovery-request.test.mjs tests/recovery-pkce.test.mjs tests/recovery-callback.test.mjs tests/recovery-session.test.mjs tests/cloud-auth-transport.test.mjs
```

Suite completa applicativa, senza runner remoti Supabase:

```powershell
& 'C:\Program Files\nodejs\node.exe' --test tests/*.test.mjs
```

La suite locale usa trasporti/store controllati e non prova invio email reale, redirect Supabase, sessionStorage nativo o browser/PWA. Il collegamento contrattuale al lifecycle è implementato nel successivo microintervento sotto; restano configurazione nella composizione dell'app, UI e callback effettivamente servito, URL consentiti/SMTP e collaudo reale separato. Non è promessa la rimozione fisica del verifier se lo storage rifiuta `removeItem`: il servizio segnala l'errore e non invia un nuovo link finché la pulizia iniziale non riesce. Organic, turnazione ciclica a matrice e Statistiche restano nel backlog.

### Collegamento al lifecycle — implementato, test positivi riferiti dall'utente

Incarico successivo limitato al collegamento tra `authentication-lifecycle.js` e il coordinatore di invio. Branch e HEAD ancora `5.-feature/sviluppo-cloud` / `121d4557b1f4363380c22101f1ecbf217a158506`. Preservate le modifiche locali di §19 (piano cloud e due nuovi file del coordinatore/test). La suite 956/956 sopra riguarda lo stato precedente a questo collegamento e non ne certifica i nuovi test.

`createAuthenticationLifecycle` accetta la dipendenza opzionale **`recoveryRequest`**, cioè l'istanza del coordinatore già composto con trasporto e store PKCE. L'istanza deve essere unica per lo store usato anche da `consumeRecoveryCallback`. Il lifecycle non crea né sceglie storage o sessioni temporanee e non riceve verifier, challenge o credenziali nei risultati. Nessun import del coordinatore nel bootstrap, configurazione automatica, UI, modifica dello storage locale o aggiornamento del Service Worker in questo microintervento. La composizione attuale dell'app continua a non fornire questa dipendenza: il recupero non è abilitato all'utente.

Contratto aggiunto:

- **`requestPasswordRecovery(email, redirectTo, signal?)`** delega al coordinatore senza passare per la transizione di autenticazione: nessun `suspend`, pulizia della presentazione, cambio backend o sessione. Il verifier salvato prima dell'invio rimane fino al callback monouso/TTL, anche se il callback arriva prima della risposta dell'invio. Un nuovo invio accettato usa un nuovo verifier e sostituisce quello precedente; un invio concorrente restituisce `busy` e conserva il tentativo in corso. Il signal dell'invio concluso resta scollegato secondo il contratto del coordinatore.
- **`cancelPasswordRecovery()`** invalida sincronicamente generazione del lifecycle e coordinatore, cancella il verifier e libera il tentativo. Un annullamento esterno tramite signal segue la pulizia del coordinatore. Nessun tentativo automatico di revocare o installare sessioni Auth da questo percorso di solo invio.
- **Cambio contesto gestito dal lifecycle:** ogni login, refresh, logout e scadenza accettati invalidano il recupero prima di sospendere/pulire la presentazione o invalidare il contesto applicativo. Coperti anche logout durante refresh, cancellazione del refresh e scadenza durante letture cloud. Un'operazione locale occupata resta protetta: una transizione rifiutata con `operation-pending` non cancella il verifier, perché non avviene alcun cambio contesto.
- L'invio non entra nel flag `busy` delle transizioni Auth: un login/logout può interromperlo senza aspettare la rete. Viceversa una transizione Auth/dati già occupata impedisce nuovi invii con `operation-pending`, senza toccare il verifier.
- Il lifecycle cattura identità del tentativo e generazione; dopo l'attesa controlla entrambe prima di restituire il risultato. Una continuazione superata restituisce `aborted` e il suo `finally` non libera il tentativo nuovo. Si somma alle protezioni già presenti nel coordinatore prima di salvare il verifier e dopo la risposta del trasporto. Nessun successo, errore o eccezione tardivi possono sostituire/cancellare il verifier corrente.
- Senza dipendenza configurata, i due metodi restituiscono `recovery-not-configured`; le API di autenticazione esistenti conservano comportamento e risultati. Una dipendenza con metodi mancanti è rifiutata alla costruzione con `TypeError`. Un'eccezione inattesa del coordinatore è sanitizzata in `recovery-request-failed`, con invalidazione del suo stato se il tentativo è ancora corrente.
- Un fallimento della pulizia PKCE non blocca logout/scadenza e non viene nascosto: il risultato Auth conserva il proprio esito e aggiunge **`recoveryCleanup: { ok: false, code: 'recovery-storage-failed' }`**. L'annullamento esplicito riporta direttamente tale errore. I limiti sulla cancellazione fisica da uno storage indisponibile rimangono quelli sopra; non si promette che il verifier sia stato rimosso quando la pulizia fallisce.

L'invalidazione automatica qui riguarda le transizioni controllate da questo lifecycle. Eventuali cambi di contesto effettuati direttamente da futuri chiamanti esterni dovranno invocare `cancelPasswordRecovery()` prima della mutazione; non è stato introdotto un osservatore globale del contesto. Bootstrap e UI dovranno rispettare questo vincolo e condividere lo stesso store con il callback. Nessuna modifica alle revoche dei token tardivi in `recovery-session.js` o al trasporto REST esistente.

Nuovo **`tests/authentication-recovery.test.mjs`, 17 casi predisposti**. Compone lifecycle, coordinatore, store e parser callback reali con trasporto e storage controllati. Copre conservazione/consumo monouso, nuovo tentativo, annullamento, abort esterno, transizioni Auth, generazione tardiva, esiti tardivi, blocco delle operazioni concorrenti, cloud occupato/local write protetta, logout durante refresh, errori di pulizia, compatibilità senza configurazione, callback prima della risposta e vecchio completamento durante un nuovo invio pendente. Nessun test, controllo sintattico, server, browser o collaudo email eseguito dall'assistente.

**Esito successivo comunicato dall'utente:** tutti i test eseguiti sono passati. Esecuzione a cura dell'utente; non sono stati comunicati conteggio, durata o riepiloghi distinti per test mirati e suite completa. Non si aggiungono quindi totali né attestazioni di assenza di test saltati/cancellati. L'esito positivo riguarda le prove automatiche riferite e non il collaudo reale del recupero password. I comandi seguenti restano disponibili per ripetere le verifiche.

Test mirati da PowerShell in `C:\Turni\Turni`:

```powershell
& 'C:\Program Files\nodejs\node.exe' --test --test-timeout=10000 tests/authentication-recovery.test.mjs tests/authentication-lifecycle.test.mjs tests/cloud-lifecycle-integration.test.mjs tests/recovery-request.test.mjs tests/recovery-pkce.test.mjs tests/recovery-callback.test.mjs tests/recovery-session.test.mjs tests/cloud-auth-transport.test.mjs
```

Suite completa applicativa, da eseguire separatamente:

```powershell
& 'C:\Program Files\nodejs\node.exe' --test tests/*.test.mjs
```

Invio email reale, configurazione del redirect, sessionStorage nativo, navigazione callback, browser/PWA e composizione del recupero con la UI restano non provati e fuori da questo collegamento. Nessun commit, push o merge.

## 20. Account — preparazione UI dell'invio del link, con blocco esplicito

Incarico successivo sullo stesso branch e HEAD, con modifiche locali precedenti preservate. Il collegamento contrattuale al lifecycle ha esito positivo riferito dall'utente, come registrato al §19. **Precisazione approvata dall'utente durante questo incarico:** non esiste ancora un callback servito; preparare la UI con invio bloccato e configurazione esplicita. Questo è il perimetro implementato. I precedenti riferimenti ai moduli isolati/non importati descrivono gli stati storici.

### Percorso e bootstrap

Account → **Password dimenticata?** riutilizza il modulo email esistente. La password viene svuotata, nascosta, esclusa dalla validazione e disabilitata; registrazione e provider social vengono nascosti. Il focus va all'email. Titolo, descrizione e istruzioni identificano il recupero; **Invia link di recupero** resta disabilitato nella configurazione consegnata. Un messaggio accessibile spiega che manca il callback. Annulla recupero/Esc ripristinano l'accesso; Indietro e Continua in locale conservano i rispettivi percorsi. Nessuna chiamata Auth viene fatta con il blocco attuale, anche tentando un submit programmatico.

Il nuovo `recovery-bootstrap.js` compone **i servizi esistenti** `createRecoveryRequest` e `createRecoveryVerifierStore`. Riceve il trasporto pubblico di `applicationCloud`, che delega al metodo REST già disponibile; non duplica PKCE né crea una sessione. Il bootstrap inietta il coordinatore nel lifecycle e collega i suoi metodi al componente Account.

Configurazione pubblica: meta HTML **`turni-recovery-redirect`**, attualmente `content=""`. Nessun default verso home, index o un percorso inesistente. Il bootstrap accetta solo un URL assoluto HTTPS della stessa origine, privo di credenziali, query e hash; ignora configurazioni mancanti/non valide senza accedere allo storage. Non legge redirect dalla query/hash dell'utente. Lo store usa `sessionStorage` risolto soltanto all'utilizzo: un accesso negato produce l'errore sanitizzato del coordinatore e non interrompe l'avvio locale. Nessuna memoria sostitutiva che prometta un recupero dopo la navigazione.

La factory riceve un'istanza del trasporto, non chiavi aggiuntive. URL/chiave pubblicabile Supabase già configurati restano quelli esistenti. Non sono state introdotte chiavi, credenziali o JWT nei file. Non viene collegata una sessione temporanea al provider ordinario. IndexedDB, accesso locale e permessi cloud non cambiano.

### Rami predisposti per una futura configurazione valida

I rami seguenti sono implementati ma non abilitati nella configurazione attuale e non collaudati realmente:

- Invio con sola email valida, doppio submit ignorato durante l'attesa; `aria-busy` sul form, con il live status esterno per non sospendere gli annunci di avanzamento. Annulla, Indietro e percorso locale restano disponibili durante l'invio.
- Esito neutro («Se l'account esiste…»), senza attestare esistenza dell'account o consegna della mail. Errori limitati a testi controllati per rete/rifiuto, rate limit e storage; nessun corpo server visualizzato.
- Focus iniziale sul comando Annulla mentre l'invio è pendente; al termine torna al submit soltanto se l'utente non ha già spostato il focus su un altro comando. Messaggi nel `role=status`/live region esistente, senza toast o modali aggiuntive.
- Annulla/Esc invalidano anche un tentativo concluso; uscire dal pannello durante l'attesa annulla l'invio. Il semplice Indietro dopo un esito positivo conserva invece il verifier per il callback, finché scade, viene annullato esplicitamente, sostituito da un nuovo invio o invalidato dal lifecycle.
- Il componente controlla proprietà del tentativo, visibilità/modo della regione, contesto di persistenza e assenza di una nuova sessione ordinaria prima di presentare risultati. `contextChanged()` viene chiamato dalla sospensione della transizione applicativa; abortisce il tentativo e pulisce la presentazione prima del cambio contesto. Risposte o eccezioni tardive non possono riaprire il recupero, sostituire messaggi successivi o sbloccare un tentativo nuovo.

Nessuna nuova coreografia: resta il Fade Through Account/calendario esistente. Il recupero modifica il modulo email nella stessa superficie con disclosure e feedback statici, senza nuove durate, curve o transizioni di schermata. Campi, pulsanti, focus e contrasto forzato riutilizzano gli stili correnti; nessuna modifica CSS. Contratto aggiornato nel Design System §7.

### Configurazione esterna, prima di abilitare l'invio

1. Implementare e pubblicare un callback HTTPS **sulla stessa origine** dell'app, capace di consumare il verifier e il codice con i servizi dedicati e completare il recupero nella sessione temporanea isolata. La pagina e l'aggiornamento password nella UI non sono parte di questo incarico. Non inserire ancora un URL inventato nel meta.
2. Nel progetto Supabase di sviluppo: **Authentication → URL Configuration → Redirect URLs**, aggiungere l'URL esatto del callback, compresa la slash finale se prevista; verificare anche Site URL. Nessuna modifica remota eseguita qui. Un redirect non ammesso può portare al fallback Supabase anziché al callback.
3. Verificare provider Email, template Reset Password e configurazione SMTP/consegna per gli account di prova. Mantenere il percorso PKCE, senza token URL gestiti dal provider ordinario. La configurazione non è una prova di invio o consegna.
4. Solo quando quel percorso esiste, valorizzare il meta con l'URL pubblico verificato e distribuire una versione coerente. Non inserire token/chiavi/password. Provare nella stessa scheda/browser: `sessionStorage` non è garantito condiviso con nuove schede, altri browser o PWA aperte dai client email.

Riferimenti ufficiali consultati: [Supabase password-based Auth](https://supabase.com/docs/guides/auth/passwords), [Redirect URLs e fallback](https://supabase.com/docs/guides/auth/redirect-urls). Nessun accesso alla dashboard o invio email eseguito.

### Distribuzione e verifiche pendenti

Cache statica **v62, 53 risorse**, con `recovery-bootstrap.js`, `recovery-request.js` e `recovery-pkce.js` nel precache. Strategia cache-first, aggiornamenti differiti e bozze conservati. Il parser callback e la sessione temporanea non sono aggiunti al grafo dell'app finché non viene implementata la loro superficie dedicata. Nessun dato cloud o credenziale nel precache.

**Nessun test, controllo sintattico, server o browser eseguito dall'assistente.** Predisposti 8 nuovi casi UI e 5 casi bootstrap/facciata Auth, oltre agli aggiornamenti del test Service Worker e della fixture DOM del calendario per il meta aggiuntivo. Coprono blocco attuale, email senza password, annullamento/Esc/uscita, esiti neutri, errori, focus, invalidazione del contesto, risultati tardivi, bootstrap senza storage e delega Auth senza installazione di sessioni.

**Esito della suite comunicato dall'utente:** 986 test, 986 superati, 0 falliti, 0 cancellati, 0 saltati, 0 todo; durata 52554.8795 ms. Esecuzione a cura dell'utente. Il riepilogo non attesta un'esecuzione separata dei soli test mirati, invio email reale, callback browser/PWA, accessibilità con screen reader o comportamento nativo dello storage. L'invio resta bloccato con il meta vuoto; nessuna abilitazione o ulteriore implementazione deriva da questo esito. Comandi conservati sotto per ripetere le verifiche.

Test mirati da PowerShell in `C:\Turni\Turni`:

```powershell
& 'C:\Program Files\nodejs\node.exe' --test --test-timeout=10000 tests/account-interface.test.mjs tests/recovery-bootstrap.test.mjs tests/authentication-recovery.test.mjs tests/recovery-request.test.mjs tests/service-worker.test.mjs
```

Suite completa:

```powershell
& 'C:\Program Files\nodejs\node.exe' --test tests/*.test.mjs
```

Prova manuale della configurazione consegnata: aprire Account e Password dimenticata?, verificare email focalizzata, password vuota/nascosta, submit disabilitato e avviso del callback; usare Annulla/Esc e Indietro/Continua in locale per tornare all'accesso/calendario. Attesi focus riconoscibile e nessuna richiesta di recupero. Ripetere chiaro/scuro, tastiera e smartphone quando autorizzato dall'utente. Restano aperti screen reader, layout/focus nativi, sessionStorage reale, email, callback browser/PWA e flusso completo di aggiornamento password. Organic, turnazione ciclica a matrice e Statistiche restano nel backlog. Nessun commit, push o merge.

## 21. Callback autonomo e aggiornamento password — implementati, verifiche pendenti

Incarico limitato alla pagina `/recovery/` e al completamento del recupero. Branch `5.-feature/sviluppo-cloud`, HEAD `121d4557b1f4363380c22101f1ecbf217a158506`, modifiche locali precedenti preservate. Il futuro hosting è un progetto Cloudflare Pages separato, con origine prevista `https://turni-cloud-dev.pages.dev/`; disponibilità del nome ancora da verificare. Nessuna configurazione di hosting/DNS, pubblicazione o modifica Supabase effettuata. La versione GitHub Pages attuale resta fuori dall'intervento.

**L'invio email resta bloccato.** `turni-recovery-redirect` nel documento principale conserva `content=""`; esistenza del callback nel repository e risultati dei test non lo abilitano. Il risultato 986/986 del §20 è storico e non certifica questo nuovo codice.

### Pagina e isolamento

- `recovery/index.html` è il documento autonomo. Carica per primo lo script classico bloccante `recovery/boot.js`, dopo la policy HTML `no-referrer` e prima di stili/moduli. Il boot conserva l'URL originario soltanto nella closure e usa subito `history.replaceState` per sostituirlo con l'URL pulito del callback; non attende DOM pronto o caricamento dei moduli. Se la pulizia fallisce, non carica il codice Auth e mostra un errore controllato: non si dichiara che l'URL sia stato rimosso quando il browser rifiuta l'operazione.
- Il percorso canonico deriva dall'URL dello script `/recovery/boot.js`, non da un redirect scelto nella query. Il target previsto è **`https://turni-cloud-dev.pages.dev/recovery/`**, con slash finale. Il parser esistente verifica origine/percorso HTTPS e accetta soltanto un `code`; rigetta hash, parametri aggiuntivi o ambigui. Il secondo scrub del parser è idempotente e precede il consumo del verifier.
- `src/recovery-page.js` compone trasporto Auth REST, store PKCE e `createRecoverySession`; `src/components/recovery.js` gestisce la presentazione. Non vengono importati `app.js`, `application-cloud.js`, provider/sessione ordinari o persistenza dei calendari. Nessun token è installato come sessione ordinaria, nessuna normalizzazione o lettura IndexedDB.
- La configurazione pubblica del progetto di sviluppo, già presente nel client, è spostata senza cambiare valori in `src/services/cloud-public-config.js`. Il client principale e il callback la condividono. Il modulo non costruisce client o sessioni; non sono aggiunti segreti o nuove chiavi. Il callback usa un trasporto dedicato con privilegi utente, senza credenziali amministrative.
- Il verifier viene letto dallo stesso `sessionStorage`/chiave del flusso di invio, usando lo store esistente con TTL locale di 15 minuti. Viene rimosso prima di rilasciarlo allo scambio. Un solo `start()` per istanza, senza scambi automatici ripetuti: refresh, link riutilizzato o contesto senza verifier richiedono un nuovo link. Il codice non viene scambiato se il parser fallisce.
- Il codice nell'URL non è sufficiente su un'altra scheda/browser/dispositivo. La pagina spiega il requisito e propone il ritorno relativo al **client di sviluppo**, poi Account → Password dimenticata?. Precisa che l'invio resta ancora bloccato in questa versione. Nessun trasferimento automatico verso il sito pubblicato o tentativo di condividere verifier/credenziali fra contesti.

### Verifica e tentativo di aggiornamento

Il form rimane nascosto fino allo scambio PKCE e alla verifica autorevole dell'identità via `/user`. Identità e scadenza sono controllate dal servizio temporaneo esistente, senza duplicarne la logica. Errori di link, replay, scadenza, verifier mancante e rete sono presentati con messaggi controllati: non si pretende di distinguere tutte le cause di un rifiuto del servizio.

La pagina chiede nuova password e conferma con `autocomplete="new-password"`, etichette e aiuto associato. Nessuna soglia arbitraria di lunghezza/complessità: input richiesto, non composto soltanto da spazi e conferma identica; i vincoli effettivi restano autorevoli sul server. Gli errori locali lasciano disponibile la sessione verificata e focalizzano il campo pertinente. La scadenza è ricontrollata prima del salvataggio, al focus della finestra e al ritorno in visibilità; non è introdotto un polling o un refresh della sessione temporanea.

Il tentativo valido usa `updatePassword` esistente. Campi svuotati e nuovamente mascherati subito dopo l'avvio; doppio invio respinto. La sessione viene consumata dal servizio prima della mutazione e revocata con logout **locale alla sessione temporanea**, indipendente dal signal di aggiornamento. Al termine il controller invalida comunque il proprio contesto. Un rifiuto remoto o esito ambiguo non ripristina la sessione: occorre un nuovo link per un altro tentativo remoto.

Un successo noto resta successo anche se la revoca remota non è confermata; il messaggio distingue la chiusura locale dalla revoca remota. Un errore di rete o annullamento durante l'aggiornamento non garantisce il rollback della password sul server: la pagina invita a provare l'accesso e, se necessario, richiedere un nuovo link. Nessun risultato positivo è mostrato prima del successo restituito dal servizio.

Annulla, Esc, link di ritorno e `pagehide` invalidano la generazione del controller, annullano l'operazione, svuotano i campi e chiamano l'invalidazione della sessione. Le risposte tardive non riaprono il form né sostituiscono il messaggio di annullamento. Revoca dei token tardivi e proprietà della sessione rimangono nel servizio già esistente. La pulizia remota è tentata ma non garantita su chiusura della pagina/assenza di rete; il JWT già emesso può mantenere validità residua lato server. Un ripristino dalla back-forward cache non riavvia automaticamente lo scambio.

### Interfaccia e PWA

Pagina statica con form/feedback immediati e navigazione nativa fra documenti: nessuna nuova animazione, curva o durata. Token, card, controlli, focus e layout mobile usano `styles/base.css`. Il boot applica il tema di sistema con i token esistenti, senza inizializzare il gestore dell'app né accedere alle preferenze LocalStorage.

Il focus iniziale va al titolo se l'utente non si è già spostato; dopo la verifica passa alla password soltanto se il titolo è ancora attivo. Durante il tentativo passa ad Annulla solo quando proveniva dai controlli del recupero; il completamento riporta al titolo se il controllo attivo sta per essere nascosto. Il link di ritorno non perde il proprio focus a causa di un esito asincrono. Live region unica esterna al form, `aria-busy` sul form durante la mutazione, validazione nativa e messaggi testuali. Nessuna verifica screen reader o di focus nativo dichiarata.

Cache principale aggiornata a **v63, 54 risorse** soltanto perché l'estrazione della configurazione aggiunge un import necessario al grafo del client. Strategia e attivazione differita invariate. Documento/boot/controller/entry del callback restano **fuori dal precache**, non viene registrato un altro Service Worker dalla pagina. Le navigazioni `/recovery/`, i relativi parametri e le richieste Auth passano alla rete: nessun fallback al documento principale, caching di codici, password, JWT o risposte Auth. Una prima apertura del callback senza rete non può completarsi; se il documento non viene caricato, nemmeno lo scrub JavaScript può essere garantito. La pagina, quando caricata, richiede comunque rete per Auth. Il supporto offline del callback non è promesso.

### Verifiche predisposte e residue

**24 nuovi casi aggiunti:** 17 in `tests/recovery-page.test.mjs` e 7 in `tests/recovery-entry.test.mjs`. Compongono controller/sessione/store/parser reali con trasporto e DOM controllati; il boot classico è esercitato tramite VM con il solo loader di modulo sostituito. Inclusi scrub prima di caricamento/Auth, cleanup rifiutato, parametri ambigui, verifier mancante/scaduto, avvio singolo, identità pendente/rifiutata, conferma password, salvataggio, chiusura, revoca incerta, scadenza, annullamento, pagehide, conservazione del focus e credenziali tardive. Un caso compone anche il vero trasporto REST con fetch sintetico. Nessuna richiesta a Supabase reale.

Il test Service Worker è aggiornato per v63/54 risorse e per il passaggio senza intercettazione di callback e richieste Auth. **Nessun test, controllo sintattico, server o browser eseguito dall'assistente.**

**Esito della suite comunicato dall'utente:** 1010 test, 1010 superati, 0 falliti, 0 cancellati, 0 saltati, 0 todo; durata 52680.2088 ms. Esecuzione a cura dell'utente con `node --test` dalla radice del repository. Il riepilogo non attesta un'esecuzione separata dei soli test mirati né prove reali di email, callback browser/PWA, storage nativo o screen reader. L'invio email resta bloccato; questo esito non autorizza pubblicazione o modifiche Supabase.

Da PowerShell in `C:\Turni\Turni`, test mirati:

```powershell
& 'C:\Program Files\nodejs\node.exe' --test --test-timeout=10000 tests/recovery-page.test.mjs tests/recovery-entry.test.mjs tests/recovery-callback.test.mjs tests/recovery-session.test.mjs tests/recovery-bootstrap.test.mjs tests/service-worker.test.mjs
```

Suite completa:

```powershell
& 'C:\Program Files\nodejs\node.exe' --test tests/*.test.mjs
```

Restano pubblicazione del client separato, verifica nome Pages, route reale e slash/query, configurazione Supabase e template/SMTP, abilitazione futura dell'invio, email reale, browser/Android/PWA installata, apertura fra schede/dispositivi, sessionStorage nativo, accessibilità e resa chiaro/scuro/contrasto forzato. La futura configurazione hosting dovrà applicare `Cache-Control: no-store` e `Referrer-Policy: no-referrer` alla pagina callback: il meta HTML non configura la cache HTTP/CDN e il passaggio attraverso il Service Worker non certifica gli header del server. L'eventuale callback aperto dalla PWA non è garantito nello stesso contesto che conserva il verifier. Nessun file di configurazione Cloudflare Pages creato, nessun intervento sulle fasi del backlog, commit, push o merge.

## 22. Artefatto statico locale per Pages — preparato, non pubblicato

Incarico successivo sul branch `5.-feature/sviluppo-cloud`, HEAD `121d4557b1f4363380c22101f1ecbf217a158506`, con modifiche locali precedenti preservate. Il callback ha esito positivo 1010/1010 riferito dall'utente al §21. Questo incarico aggiunge soltanto packaging statico e documentazione: applicazione, IndexedDB, Supabase, GitHub Pages attuale e blocco dell'invio email restano invariati. Cache applicativa ancora **v63, 54 risorse**: nessun cambiamento runtime richiede un incremento.

Nuovi `scripts/build-static.mjs`, `scripts/static/404.html`, `scripts/static/_headers`, `tests/static-artifact.test.mjs` e [istruzioni di build/Pages](static-artifact.md). `.gitignore` esclude `dist-pages/`, record locale di ownership e directory tecniche di staging/backup. Il presente paragrafo aggiorna lo stato storico del §21: i due file di supporto hosting sono ora preparati per l'output, senza aver creato il progetto Pages o applicato impostazioni remote.

La procedura non usa npm, non esegue app/SW e non effettua richieste di rete. Raccoglie i grafi dei documenti principale e callback con sole risorse pubbliche raggiungibili, controlla riferimenti assoluti/relativi, maiuscole, dipendenze dinamiche nel modello letterale adottato, scope/start URL del manifest e corrispondenza esatta del precache. I link di ritorno vengono controllati senza fondere il grafo callback con quello dell'app. Vengono respinti percorsi privati, symlink/junction, import non risolvibili e pattern concreti di credenziali private; la configurazione pubblica del client resta una risorsa necessaria già esistente.

L'artefatto comprende un vero `404.html` alla radice, senza script o redirect automatico, per evitare il fallback SPA del futuro hosting su percorsi inesistenti. `_headers` predispone `Cache-Control: no-store` e `Referrer-Policy: no-referrer` su `/recovery` e `/recovery/*`. Sono file dell'output; gli header effettivi e i redirect del CDN rimangono da provare sull'URL pubblico. Nessun `_redirects` o rewrite al client attualmente pubblicato.

La scrittura avviene in staging e sostituisce soltanto un output riconosciuto dal record `.dist-pages-owner.json`, tenuto **fuori** dalla cartella pubblica. Prima di rimuovere directory generate vengono verificati target assoluti reali dentro il workspace. Un output/record inatteso ferma la procedura e viene preservato. Nessuna cancellazione del repository o dei dati applicativi.

**Esecuzioni effettive:** build locale e ricostruzioni eseguite con uscita 0, inclusa la versione conclusiva della procedura. Output generato in `C:\Turni\Turni\dist-pages`, **63 file**, di cui 54 nel precache e 10 nel grafo callback (con dipendenze condivise, quindi non sommabili). Manifest risolto a `/`, callback a `/recovery/`, invio email disabilitato. Verificato con Git che output e record locale siano ignorati. I controlli incorporati nella build sono ispezioni testuali/filesystem dei percorsi e delle risorse, non controlli sintattici JavaScript né prove HTTP.

**16 test aggiunti in `tests/static-artifact.test.mjs`.** Coprono composizione e byte invariati, esclusioni, ricostruzione/pulizia dei residui, output non riconosciuto, errori di raccolta, import dinamici, riferimenti privati, credenziali sintetiche accidentali, manifest, precache/documento SW, blocco invio, isolamento callback, case dei percorsi e 404/header. Nessuna suite o test mirato, controllo sintattico, server o browser avviato dall'assistente.

**Esito successivo della suite comunicato dall'utente:** 1026 test, 1026 superati, 0 falliti, 0 cancellati, 0 saltati, 0 todo; durata 52997.1987 ms. Esecuzione a cura dell'utente con `node --test`. Non attesta un'esecuzione separata dei soli test mirati né verifiche HTTP, hosting, email reale, browser/PWA o accessibilità. L'artefatto resta non pubblicato e l'invio email bloccato; nessuna operazione remota è autorizzata da questo esito.

Valori da inserire **in seguito** nel progetto Cloudflare Pages separato:

| Campo | Valore |
| --- | --- |
| Repository | `vanbaulos-prog/Turni` |
| Branch | `5.-feature/sviluppo-cloud` |
| Root directory | Radice del repository |
| Framework | None |
| Build command | `node scripts/build-static.mjs` |
| Build output directory | `dist-pages` |

Comandi PowerShell dalla radice già usata dall'utente:

```powershell
node scripts/build-static.mjs
node --test tests/static-artifact.test.mjs
node --test
```

Solo il primo comando è stato eseguito dall'assistente. Nessun progetto Pages, deploy, DNS, Supabase, commit, push o merge effettuato. Restano da controllare sull'origine pubblica: contenuto/branch servito, `/recovery/` e slash/query, veri HTTP 404, MIME dei moduli, header/redirect, scope/worker/PWA e assenza di intercettazione Auth. Invio reale e abilitazione email restano fuori perimetro. La procedura completa e la lista delle verifiche pubbliche sono in [static-artifact.md](static-artifact.md).

## 23. Lettura rete prima su Pages — v64, verifiche pendenti

Branch `5.-feature/sviluppo-cloud`, HEAD iniziale `15652abf6d1188eda2afb5b632891373f84798d1`, working tree inizialmente pulito. Letti worker e bootstrap Turni e `sw.js` di Iron Legacy al riferimento locale `origin/sviluppo-iron-legacy`, commit `5f4de312499e71e4710349226e241b50d45c02b8`. Riutilizzato il criterio rete prima, senza le sue chiamate automatiche a `skipWaiting()` e `clients.claim()`.

La cache **v64** contiene ancora 54 risorse. Il documento canonico è la radice dello scope (`/` su Pages, sottocartella su GitHub Pages); `/index.html` è soltanto un alias di navigazione. File fisico e artefatto restano `index.html`. Installazione e fallback usano la chiave canonica, evitando di precaricare il redirect Pages. Le navigazioni ammesse richiedono direttamente il documento canonico, senza query: la query nell’indirizzo del client resta intatta. Una risposta di navigazione con redirect seguito viene ricostruita con corpo, status e header per non restituire una risposta marcata come redirected al navigatore.

Per documento e risorse della allowlist, il fetch usa `cache: 'no-cache'` (rivalidazione della cache HTTP) e redirect seguiti. Solo un errore di fetch/lettura porta al fallback nella cache del worker attivo; senza copia l’errore resta tale. Un HTTP 404/500 rimane risposta di rete, non viene mascherato. Le risposte online non riscrivono singole voci della shell installata. Callback `/recovery/`, moduli non precache del callback, Auth/API, altre origini, URL sconosciuti e richieste non GET restano fuori dall’intercettazione. Nessuna cache di sessioni o dati Auth.

**Compromesso esplicito:** dopo l’attivazione della v64, un caricamento online può mostrare HTML e asset del deploy più recente anche mentre un nuovo worker attende; non è garantita una versione atomica online durante un deploy o fra import differiti. Offline si torna alla shell completa installata dal worker attivo, che può essere precedente a quella vista online. La rivalidazione non scavalca risposte errate o non aggiornate del CDN. Non vengono ricaricati documenti aperti, svuotate bozze o modificati IndexedDB e sessioni.

**Attivazione conservata:** bootstrap `app-update.js` invariato, stesso intervallo alla ripresa e sospensione con worker waiting/installing. Nessun messaggio di attivazione, reload, `skipWaiting()` o `clients.claim()`. Un vecchio worker cache-first già attivo non cambia comportamento perché è cambiato il file sul server: la prima adozione della v64 richiede chiusura di tutte le schede/PWA controllate e riapertura, secondo il ciclo nativo. Il solo reload può non bastare. Non usare Bypass for network per certificare la correzione.

Test aggiornati/predisposti per HTML e asset nuovi, fallback offline, alias/query alla radice e sotto scope, redirect seguito, errori HTTP, shell non riscritta, esclusioni callback/Auth/API e waiting senza reload/attivazione con stato bozza sintetico. Quest’ultimo verifica soltanto il contratto del bootstrap con oggetti controllati, non una bozza nel browser reale. Il test di packaging mappa la route `/` al file `index.html` e mantiene il rifiuto di un documento callback come shell.

**Nessun test, build, controllo sintattico, server o browser eseguito per questa revisione.** Il risultato precedente 1026/1026 comunicato dall’utente non verifica la v64. L’output locale `dist-pages` non è stato rigenerato. Invio email ancora bloccato; Supabase, hosting e GitHub Pages non modificati. Restano prove reali senza bypass: primo passaggio v63→v64, nuova rete mentre un worker attende, bozze/multiple istanze, offline, redirect/MIME/header e callback senza intercettazione. Nessun commit o push.

Procedura manuale sul futuro deploy di sviluppo, senza cancellare storage o registrazioni:

1. In DevTools → Application → Service Workers lasciare disattivati **Bypass for network** e **Update on reload**; non usare Skip waiting. Controllare che il worker appartenga alla sola origine di sviluppo.
2. Far controllare l’aggiornamento tramite Update (controllo del file, non Skip waiting) oppure con una ripresa dopo almeno 60 secondi. Se v63 controlla ancora la pagina, aspettarsi v64 waiting. Chiudere tutte le schede e la PWA di questa origine, poi riaprire: attendere v64 attiva. Non cancellare cache/IndexedDB per ottenere il risultato.
3. Ricaricare `/` e aprire `/index.html` anche con una query innocua. Con v64 attiva, attesi documento e asset online correnti, nessun errore di risposta redirect, documento HTML e moduli con MIME corretti. Il pannello Network può indicare il Service Worker anche quando questo usa la rete: controllare i contenuti restituiti.
4. Attivare Offline nel pannello Network e ricaricare: attesa shell v64 installata, inclusi CSS/moduli. Disattivare Offline. Aprire `/recovery/` senza codice/verifier: atteso errore controllato e percorso per nuovo link, nessun fallback al calendario. Offline il callback non è garantito e non deve diventare l’app principale.
5. In un successivo deploy autorizzato, mantenere una bozza e più istanze aperte, poi controllare gli aggiornamenti. Attesi worker nuovo waiting, nessun reload/attivazione forzata e bozza conservata nel documento aperto. Una distinta nuova navigazione online con v64 deve leggere i file del deploy più recente; offline deve ancora usare la shell v64. Non ricaricare la scheda della bozza per questa prova. Chiudere infine tutte le istanze e verificare l’attivazione naturale successiva.

Questi passaggi sono istruzioni, non esiti già verificati. La prova del punto 5 richiede un successivo deploy e non può essere certificata dal solo primo caricamento della v64.

## 24. Abilitazione invio PKCE sulla sola origine di sviluppo — v65, non verificata

**Esito successivo comunicato dall'utente:** 1033 test eseguiti, 1032 superati, 1 fallito, nessuno cancellato/saltato/todo; durata 52962.8643 ms. Il fallimento è nel packaging statico (EPERM Windows su rename stage → dist-pages), non nell'invio Auth; la suite non è comunque interamente positiva e non certifica email reale o callback browser. Correzione circoscritta al retry limitato delle rinomine con quattro test aggiunti, ancora da eseguire; dettagli in `static-artifact.md`, Protezione dell'output. Cache v65 invariata, nessuna build o test eseguito dall'assistente.

Branch `5.-feature/sviluppo-cloud`, HEAD iniziale `465f8e17791ea7346626ef5e9f9bf1c5e1b33708`, working tree inizialmente pulito. L'utente conferma pubblicazione di `https://turni-cloud-dev.pages.dev/`, callback `/recovery/` raggiungibile, Site URL `https://turni-cloud-dev.pages.dev/` e Redirect URL esatto `https://turni-cloud-dev.pages.dev/recovery/` configurati in turni-dev. Queste sono informazioni dell'utente, non verifiche remote dell'assistente.

Il meta pubblico indica il callback esatto. `recovery-bootstrap.js` richiede sia l'origine esatta `https://turni-cloud-dev.pages.dev` sia quel redirect completo con slash finale. GitHub Pages, localhost, HTTP, porte diverse, preview Pages e ogni altra origine restano disabilitati prima di costruire il coordinatore o accedere allo storage. Non sono previste eccezioni configurabili tramite query, hash o fallback al Site URL. Anche il coordinatore esposto dal bootstrap respinge un target alternativo senza alterare il verifier corrente. Le costanti pubbliche non sono credenziali e non costituiscono un controllo dei permessi server: RLS/Auth rimangono autorevoli.

Il bootstrap riutilizza request, store PKCE e lifecycle esistenti: verifier conservato prima dell'invio, annullamento e cambio contesto invalidano il tentativo; risposte tardive non cancellano il verifier nuovo né aggiornano la vecchia UI. Sessione di recupero temporanea separata, nessun token installato come sessione ordinaria, nessun cambiamento a IndexedDB, permessi, API di persistenza o servizi callback. Messaggi corretti per origini escluse e percorso per nuovo link. Nessuna nuova animazione.

Cache **v65, 54 risorse**. Strategia rete prima/fallback installato e attivazione differita v64 conservate. La build ammette solo il nuovo meta esatto e dichiara `recoveryEmailEnabled: true` con `recoveryEmailOrigin`: significa abilitato esclusivamente su quell'origine. Output non rigenerato in questo incarico. Nessuna modifica a dashboard, hosting, credenziali o impostazioni GitHub Pages.

Test aggiornati per origine consentita ed escluse, callback esatto/alias, HTML, packaging, versionamento cache e feedback. Nuovi casi compongono bootstrap e lifecycle per annullamento, nuovo tentativo e risposte tardive positive/negative/eccezioni, con trasporto e storage sintetici. **Non eseguiti test, build, controlli sintattici, server o browser.** Nessun esito precedente certifica questa revisione. Nessun commit, push o operazione remota.

### Prova manuale dopo il deploy v65

1. Usare un account sintetico già esistente in turni-dev, con casella accessibile e password precedente nota; non usare un account reale. Senza Bypass for network o Update on reload, verificare il caricamento del nuovo client. Se necessario lasciare attivare naturalmente il worker chiudendo tutte le istanze. Nessuna cancellazione dello storage.
2. Nel browser sulla sola origine di sviluppo aprire Account → Password dimenticata?, inserire l'email sintetica e inviare. Attesi stato occupato, Annulla disponibile e messaggio neutro che non rivela se l'account esiste. Attendere l'email, controllando anche spam; il solo messaggio UI non prova la consegna.
3. Tenere la scheda originale. Copiare l'indirizzo completo del link ricevuto nell'email e navigarlo nella **stessa scheda**: non incollarlo in chat o log. Il passaggio attraverso il link Supabase deve terminare sul callback esatto; codice e parametri devono essere rimossi immediatamente dall'indirizzo. Non chiudere la scheda originale e non fare un nuovo invio nel frattempo.
4. Attesi identità verificata e form nuova password/conferma. Inserire una password sintetica diversa, rispettando la policy server. Verificare anche la conferma non coincidente: nessuna mutazione. Con conferma valida inviare una sola volta: attesi campi svuotati, esito positivo solo dopo risposta riuscita e chiusura della sessione temporanea; nessun accesso automatico ordinario.
5. Tornare al client di sviluppo ed effettuare un accesso esplicito con la nuova password: atteso successo. Uscire e provare quella precedente: atteso rifiuto. Non confondere una sessione già aperta con un nuovo login. Un aggiornamento password non promette invalidazione immediata di ogni JWT ordinario già emesso.
6. Richiedere un altro link, annullare il recupero e poi tentare di aprirlo nella stessa scheda: attesa assenza di verifier e percorso per un nuovo link. Un ritardo di rete non deve riaprire una UI annullata; consegna di un'email già richiesta può comunque avvenire. Un errore o annullamento durante la mutazione può lasciare l'esito server incerto: provare l'accesso, non promettere rollback.
7. Sulle altre origini già disponibili (GitHub Pages e localhost, senza avviare nuovi server in questo incarico), verificare invio disabilitato e assenza di richieste Auth di recupero. Non cambiare origine o configurazione per abilitare la prova.

### Altra scheda, browser, dispositivo o PWA

Il verifier è in sessionStorage del contesto richiedente, non nel link e non sincronizzato. Un'altra scheda senza copia del verifier, browser/dispositivo diverso o PWA con storage separato deve mostrare il problema e il percorso per richiedere un nuovo link nel contesto corretto, senza abilitare il form password o installare sessioni ordinarie. Alcune schede create con opener possono ricevere una copia iniziale del sessionStorage: non garantire un fallimento universale in ogni nuova scheda né un coordinamento globale anti-replay; il codice Auth resta monouso lato server. Non trasferire manualmente verifier, token o storage. Per completare la prova positiva tornare a un nuovo tentativo nella stessa scheda; apertura automatica dal client email e PWA installata richiedono prove distinte. Scadenza, link usato, rete, focus nativo, tastiera e screen reader restano da verificare realmente.

## 25. Conferma e indicazioni password — v66, non verificata

Esito successivo comunicato dall'utente: **1054/1054 test superati**, zero fallimenti/cancellazioni/saltati/todo, durata 53086.67 ms. È un esito della suite eseguita dall'utente, non del recupero reale. Nelle prove email successive il callback ha segnalato verifier non disponibile; nessuna riuscita del recupero completo attestata. Analisi e diagnostica nel §26.

Branch `5.-feature/sviluppo-cloud`, HEAD iniziale `9ca5223b5869d1d8039cdcc519eabf42276d7f2d`, working tree inizialmente pulito. Letti AGENTS, Design System, specifica motion, documentazione Auth del piano e `supabase/README.md`. Nessun valore del minimo password o delle regole effettivamente attive è confermato in questi documenti; non sono stati letti o modificati dashboard/configurazione remota. L'esito precedente dell'utente, 1037/1037 test superati (53067.6449 ms), non certifica la v66. L'utente ha inoltre confermato ricezione di un'email di recupero, ma il tentativo callback descritto è stato rifiutato: il recupero reale completo non è dichiarato riuscito.

### Contratto implementato

Solo Crea account e Imposta nuova password. Il login resta con un campo password. Crea account ora apre una modalità dedicata senza inviare: email, password e Ripeti password; invio soltanto dal submit successivo. Password precedentemente digitata per il login azzerata al cambio modalità. Torna all'accesso/Esc chiudono la modalità e azzerano entrambi i campi; Annulla/Indietro/locale/cambio contesto invalidano l'eventuale richiesta pendente, senza promettere annullamento della creazione già ricevuta dal server. Risposte tardive non aggiornano la vecchia vista né liberano lo stato occupato di un tentativo nuovo. Nessuna installazione di token eventualmente restituiti dalla registrazione.

Nel callback la conferma esisteva già: mantenuto lo stesso campo, etichetta ora Ripeti password. Servizio condiviso `password-fields.js`: controllo locale di campi vuoti/non solo spazi e uguaglianza esatta, errore testuale associato tramite aria-describedby/aria-invalid e custom validity, focus al primo campo errato e annuncio generico senza ripetere la password. Correzione del campo pulisce l'errore. La validazione nativa dei campi required rimane attiva. Errori locali non consumano la sessione temporanea né fanno richieste remote.

Indicazioni testuali durante input/change: consiglio iniziale, lunghezza inferiore a 15 caratteri Unicode, ripetizioni evidenti, lunghezza consigliata raggiunta con avvertenza esplicita che non garantisce robustezza. È una guida limitata, non uno stimatore di entropia o un controllo delle password compromesse. Il testo live cambia solo con la categoria; non contiene frammenti, conteggi o la password. Nessuna trasmissione per valutarla, nessun log, URL, storage o dataset con password/valutazioni. Nessuna libreria o dipendenza, barra animata o nuova coreografia. Password e conferma restano soltanto nei normali campi e nell'operazione Auth in memoria; il browser/password manager può conservarle secondo le scelte dell'utente.

Autocomplete new-password per creazione/conferma e recupero; current-password per il login. Incolla e password manager non intercettati; nessun minlength/maxlength/pattern imposto dal client, né trim/troncamento/normalizzazione del valore inviato. Password lunghe e spazi significativi inoltrati intatti: questo non promette accettazione di qualsiasi lunghezza da parte del server, che mantiene i propri limiti.

Il trasporto classifica solo i codici macchina `weak_password` (code/error_code) su signup e aggiornamento password, HTTP 400/422, come `weak-password`; messaggi/reasons grezzi scartati. Gli altri percorsi, incluso login, mantengono il contratto. In registrazione i campi vengono svuotati, il rifiuto è associato al campo password ed è possibile un nuovo tentativo esplicito. Nel recupero il codice attraversa il servizio temporaneo: revoca e consumo della sessione conservati, esito chiaro con richiesta di nuovo link per riprovare. Nessun successo anticipato o sessione ordinaria.

Cache **v66, 55 risorse**, aggiunto solo il servizio condiviso al grafo principale. Callback ancora fuori precache; Auth/API escluse, rete prima/fallback installato e attivazione differita invariati. Nessun cambiamento a IndexedDB, permessi, SQL o dati. Nessuna build eseguita: output dist-pages non rigenerato.

### Requisiti server e proposta da configurare manualmente

**Proposta, non configurazione applicata:** minimo 15 caratteri per nuove password nel progetto turni-dev, coerente con l'autenticazione a singolo fattore attuale e NIST SP 800-63B-4 §3.1.1.2. Preferire password uniche generate o frasi lunghe; non rendere obbligatoria una miscela di maiuscole, numeri e simboli solo per soddisfare l'indicatore. La guida NIST è il riferimento scelto per questa proposta; Supabase offre anche opzioni di composizione, che non sono automaticamente abilitate o replicate dal client. [NIST, password](https://pages.nist.gov/800-63-4/sp800-63b.html), [Supabase, password security](https://supabase.com/docs/guides/auth/password-security).

In dashboard, selezionare **turni-dev (`duksuhxqrdbzqojnbjku`) → Authentication → Sign In / Providers → Email** (la sezione Email può essere sotto Providers nella versione della dashboard), annotare i valori attuali e impostare **Minimum password length = 15**, quindi salvare solo dopo la decisione dell'utente. Non modificare JWT, sessioni, conferma email, redirect, SMTP o altri controlli in questo intervento. Valutare separatamente protezione da password compromesse, soggetta al piano Supabase, senza dichiararla attiva. Il client non impone il consiglio dei 15 caratteri prima che il server venga configurato; i requisiti effettivi vengono sempre applicati da Auth. La proposta non modifica retroattivamente le password degli account esistenti.

### Test predisposti e prove da fare senza consumare email ora

Aggiornati test Account e Recupero per conferma/focus, vuoti/mismatch, successo, password lunghe, consigli durante digitazione, rifiuto server sanitizzato, annullamento/context change/risposte tardive e consumo della sessione temporanea. Nuovo `tests/password-fields.test.mjs`; test trasporto per weak_password e JSON/errori generici; fake DOM del calendario aggiornato con custom validity; precache adeguato. **Non eseguiti test, controlli sintattici, build, server o browser.** Nessun commit/push o email di prova inviata dall'assistente.

1. Finché la quota email non è rinnovata: aprire Crea account, verificare che il solo ingresso non invii richieste; provare vuoti, mismatch, incolla, password manager, consigli e Torna all'accesso/Esc. Attesi nessun signup con dati non validi, focus al campo pertinente, login di nuovo con un solo campo e password azzerate. Non premere submit con dati validi: potrebbe consumare email.
2. Nel recupero senza una sessione verificata il form resta nascosto. Non richiedere link ripetuti per provare gli stili: i test locali usano trasporto sintetico e non inviano email. Le prove form/password manager/focus del callback reale attendono un tentativo valido dopo rinnovo quota.
3. Dopo rinnovo quota e deploy autorizzato: con email sintetica accessibile, aprire Crea account, inserire due password uguali conformi alla policy server e inviare **una volta**. Attesi occupato, campi svuotati, esito neutro e nessun login automatico; completare la conferma email se richiesta e poi accesso esplicito. Non ripetere signup per indagare un ritardo di consegna.
4. Recupero: con account sintetico già confermato richiedere **un** link, navigarlo nella stessa scheda; verifier e scadenza verificati prima di mostrare il form. Mismatch/vuoti mantengono la sessione e non inviano update; correggere, verificare incolla/suggerimenti e inviare una sola password nuova conforme. Attesi sessione temporanea chiusa, nuovo accesso esplicito possibile, vecchia password rifiutata. Un rifiuto server richiede un altro link; evitare appositamente richieste deboli reali durante la quota ridotta, coperte dai test sintetici predisposti.
5. Browser/scheda/dispositivo diversi e PWA installata mantengono i limiti PKCE del §24. Da verificare realmente mobile, focus nativo, tastiera, screen reader, tema/contrasto, autofill e geometria. Le prove non sono dichiarate superate.

## 26. Diagnostica circoscritta del recupero — v67, non verificata

Incarico limitato alla diagnosi. Branch `5.-feature/sviluppo-cloud`, HEAD iniziale `d3ee736115426feb2dae1c21cb1ca347730d386e`, working tree inizialmente pulito. Letti request, store PKCE, lifecycle, bootstrap e callback. Il caso reale segnalato dall'utente (presenza locale prima della navigazione, callback rifiutato, nessun token exchange osservato) non ha ancora una causa dimostrata; un errore dell'invio successivo al salvataggio è un percorso possibile, non una conclusione sul tentativo passato.

### Dati e confine della diagnostica

Abilitata soltanto nei due bootstrap reali, nello **stesso sessionStorage per origine/scheda** già utilizzato. Una sola chiave separata `turni.recovery.status.v1` con tre codici allowlist (`request`, `verifier`, `callback`), sostituita sul posto: nessuna cronologia, email, password, verifier, challenge, codice callback, token, URL, timestamp diagnostico o identificativo di tentativo/dispositivo. Non si aggiungono LocalStorage, cookie, IndexedDB, cache offline, invii a server, log o strumenti analitici. I codici restano nella sessione della scheda e non prolungano la validità del verifier (TTL 15 minuti invariato). Nessun ampliamento del contesto o del supporto fra dispositivi; uno storage clonato dall'opener può clonare anche i codici e non identifica una scheda in modo affidabile.

La chiave diagnostica non contiene credenziali e non autorizza alcuna operazione: le decisioni Auth usano sempre codice monouso, verifier effettivo, scadenza, verifica identità e sessione temporanea. La diagnostica è best effort: JSON malformato, errori di lettura/scrittura e codici sconosciuti non devono impedire un invio o indebolire cancellazione e consumo. `inspect()` legge senza consumare o modificare dati. `consume()` legacy conserva stringa/null ed errori di storage; `consumeDetailed()` aggiunge ragioni allowlist senza rilasciare un verifier non valido e rimuove il valore prima di restituirlo, come prima.

### Codici e significato

| Gruppo | Codici principali | Evidenza |
| --- | --- | --- |
| Invio | `request-unobserved`, `send-pending`, `send-succeeded`, `send-failed`, `send-rate-limited`, `request-invalidated` | Ultimo stato osservato dal coordinatore. `send-succeeded` non prova consegna email né esistenza account. Dopo una navigazione `send-pending` non prova che la vecchia richiesta sia ancora attiva. |
| Verifier | `verifier-absent`, `verifier-valid`, `verifier-expired`, `verifier-malformed`, `verifier-consumed`, `verifier-invalidated`, `recovery-storage-failed` | Validazione locale reale e, dopo rimozione, ultimo motivo noto. Nessun valore segreto nella lettura diagnostica. |
| Contesto | `storage-context-known`, `storage-context-unconfirmed`, `storage-unavailable` | Presenza di dati locali riconoscibili, nessuna traccia riconoscibile oppure accesso allo storage negato. Non è un confronto d'identità fra schede. |
| Callback | `callback-unobserved`, `callback-invalid`, `callback-cleanup-failed`, `callback-load-failed`, `callback-verifier-rejected`, `exchange-pending`, `exchange-failed`, `session-ready`, `callback-cancelled`, `password-update-pending`, `password-update-failed`, `password-updated` | Ultima fase locale del callback; il codice pulizia/caricamento può essere mostrato dal boot senza inizializzare Auth. |

**Limite esplicito sul contesto diverso:** senza una traccia condivisa fuori dalla sessione corrente non si può distinguere con certezza una nuova scheda/browser/dispositivo da uno storage cancellato o da una richiesta effettuata con una versione precedente alla diagnostica. Nessuna persistenza più ampia introdotta per forzare questa distinzione. Si mostra `storage-context-unconfirmed` e un messaggio recuperabile che elenca le possibilità. `storage-context-known` non garantisce che il link corrisponda all'ultimo invio. Dopo il consumo il riepilogo può conservare il motivo, ma non è un audit storico dei tentativi. I metadati possono essere alterati dall'utente e non sono una prova server.

### Presentazione e comportamento conservato

Account → recupero: dettagli tecnici nativi, chiusi inizialmente, con Aggiorna stato locale (nessun invio, nessun consumo, disponibile durante il busy). Lo stato utente rimane la live region esistente; i dettagli non annunciano segreti o errori grezzi. Callback: dettagli con gli stessi codici e messaggi distinti per scadenza, dati locali malformati, consumo precedente, invio pendente/fallito/limitato, invalidazione e contesto non confermato. L'evidenza del contesto viene acquisita prima che il tentativo scriva la propria traccia diagnostica; non viene sostituita con una falsa conferma della richiesta originale. Non si sposta il focus per aggiornare i dettagli; errori e annullamento conservano le regole del componente.

Il lifecycle non richiede un secondo coordinatore: le chiamate già esistenti a invalidate producono `request-invalidated`. Vecchi esiti non correnti non possono sovrascrivere lo stato di un invio nuovo. Lettura prematura non equivale a successo dell'invio: se segue errore/rate limit la cancellazione continua e il riepilogo la spiega. Il callback con verifier valido resta consentito anche prima della risposta dell'invio, come nel contratto precedente. Nessun ripristino automatico di verifier, ampliamento a più schede, retry email, modifica a token/sessioni, policy Supabase o protezioni PKCE.

Cache **v67, 55 risorse**, nessun nuovo modulo nel grafo: aggiornati store/coordinatore/integrazioni e markup. Bootstrap e documenti callback restano fuori precache; Auth/API escluse e attivazione differita invariate. Nessuna build eseguita, output dist-pages non rigenerato. I contenuti dello storage diagnostico non vengono inclusi nell'artefatto né nei backup; il nome della chiave è naturalmente presente nel codice pubblico.

### Verifiche predisposte e prossima prova singola

Nuovo `tests/recovery-diagnostics.test.mjs`: ispezione durante invio poi errore/rate limit, successo e consumo monouso, cancellazione dal lifecycle, scadenza e malformazione, due storage isolati, risposta tardiva, consumo prima della risposta, diagnostica negata, cancellazione verifier negata e sanitizzazione. Aggiornati test bootstrap/entry per la sola scrittura dei codici, test UI Account e callback per dettagli/messaggi, versione cache. **Nessun test, controllo sintattico, build, server o browser eseguito; nessuna email reale inviata. Nessun commit o push.** I 1054 test della v66 sono un esito storico dell'utente.

Procedura da eseguire dopo test e deploy autorizzato della v67, senza leggere storage/URL sensibili:

1. Attendere la disponibilità della quota email, usare un account sintetico già esistente e la scheda originale del client di sviluppo. Nessun Bypass for network o attivazione forzata; verificare che la nuova UI abbia Dettagli tecnici del recupero. Non cancellare dati o storage per preparare la prova.
2. Aprire Account → Password dimenticata? → Dettagli tecnici. Fare **un solo invio**. Durante l'attesa premere Aggiorna stato locale: annotare esclusivamente i quattro codici, normalmente `send-pending` e poi `verifier-valid` dopo la generazione. Il pulsante di aggiornamento non invia email. Non premere Annulla.
3. **Aspettare l'esito finale** dell'invio, quindi aggiornare i dettagli. Procedere solo con `send-succeeded · verifier-valid · storage-context-known · callback-unobserved`. Se compare `send-failed`, `send-rate-limited`, `request-invalidated` o un errore storage, fermarsi e riportare i codici senza aprire vecchie email e senza ripetere l'invio.
4. Copiare il link dell'email ricevuta senza cliccarlo, navigarlo nella barra della **stessa scheda** entro i 15 minuti, senza altro invio/cambio account. Non copiare il link in chat o log. Non ricaricare il callback. Il link attraversa Supabase; i dettagli tecnici della pagina finale sono sufficienti per questa diagnosi, senza HAR/Network con credenziali.
5. Aprire Dettagli tecnici nel callback e riportare solo codici e messaggio utente. `callback-verifier-rejected` insieme al codice verifier individua lo stop locale prima di `/token`; `exchange-failed` con `verifier-consumed` indica che il verifier era stato trovato e lo scambio/verifica successivi sono falliti; `session-ready` indica verifica riuscita e form disponibile. Un passaggio da contesto noto prima del link a non confermato nel callback individua perdita di evidenza fra i due documenti, senza dimostrare da solo se fosse una scheda diversa o una cancellazione esterna.
6. Se il form è disponibile, completare un solo aggiornamento e verificare `password-updated`, nuovo accesso e vecchia password rifiutata. Se c'è un errore, fermarsi: niente refresh, altri invii, recupero manuale del verifier o trasferimenti fra schede. Screen reader, focus nativo, PWA e percorso email restano prove reali da svolgere, non risultati già ottenuti.

## 27. Invalidazione da callback rifiutato — v68, verifiche pendenti

Incarico limitato al percorso errato. Branch `5.-feature/sviluppo-cloud`, HEAD iniziale `62875e14c2a06c2846857636c657a74cc111cac1`, working tree inizialmente pulito. Prova reale riferita dall'utente, non eseguita dall'assistente: nella scheda Account `send-succeeded · verifier-valid · storage-context-known · callback-unobserved`; callback in un altro contesto `verifier-absent · storage-context-unconfirmed · callback-verifier-rejected`; tornando all'originale `send-succeeded · verifier-invalidated · storage-context-known · callback-invalid`.

### Causa locale e limite dell'evidenza

Nella v67 il ramo `!valid` di `consumeRecoveryCallback()` chiamava `verifierStore.clear()` **prima** di restituire invalid-callback e registrava callback-invalid. Vi entravano sia un link malformato sia la sola pagina canonica `/recovery/`, senza query/hash: una visita o ricarica dell'indirizzo già ripulito da replaceState diventava quindi una cancellazione della richiesta locale. Queste operazioni lasciavano invariato send-succeeded, producendo la combinazione osservata. In aggiunta `createRecoveryPage.cancel()` cancellava il verifier anche a pagina già terminata: pagehide o il link di ritorno ripetevano quella pulizia senza verificare se il callback avesse acquisito il tentativo.

Questo è un percorso concreto del codice individuato prima della correzione, non un risultato di test eseguiti. La traccia identifica il callback rifiutato come origine locale dell'invalidazione; **non distingue quale URL non valido abbia realmente aperto la scheda originale**. Il caso canonico senza codice è un riproduttore minimo, non un'affermazione sulla navigazione fisica dell'utente. Lo storage separato dell'altra scheda non cancella quello originale; due storage isolati sono modellati esplicitamente nei test. Il fatto che il link passi da un altro contesto può aver già consumato il link lato Supabase, distinto dalla successiva cancellazione del verifier originale: non si dichiara che quel link sia riutilizzabile.

### Censimento delle invalidazioni

| Percorso | Operazione e diagnostica | Esito dell'analisi |
| --- | --- | --- |
| Coordinatore invio | Nuovo invio accettato cancella il vecchio verifier prima della generazione; errore/rate limit cancellano e registrano send-failed/send-rate-limited; invalidate cancella e registra request-invalidated. | Conservato, non corrisponde da solo a callback-invalid con send-succeeded. |
| Lifecycle Auth | run per login/refresh/logout/scadenza, cancellazione refresh, uscita durante refresh, ramo scadenza con lettura pendente ed eccezione del coordinatore invalidano tramite l'API esistente. | Conservato, traccia request-invalidated. |
| Account | Annulla recupero/Esc invalidano anche l'invio concluso; chiusura/locale/show interrompono un invio ancora pendente; cambio contesto e risposta non più pertinente invalidano. La chiusura normale dopo invio concluso conserva il verifier. | Conservato. contextHooks.suspend chiama Account.contextChanged; nessun nuovo hook aggiunto. |
| Store PKCE | clear elimina; consumeDetailed elimina prima del rilascio, valida forma e TTL e registra consumed/expired/malformed/absent. inspect non muta. | Conservato, nessun restore o estensione TTL. |
| Callback rifiutato | La v67 eliminava il verifier per input mancante/malformato; pagehide/ritorno potevano eliminarlo nuovamente dopo il rifiuto. | **Unico comportamento corretto in questo intervento.** |
| Callback valido | Consuma prima dello scambio, revoca/invalida la sessione temporanea su annullamento/uscita e dopo l'aggiornamento. | Conservato, nessuna sessione ordinaria. |
| Boot callback | pagehide impedisce avvio tardivo del modulo; replaceState ripulisce URL ma non cancella lo storage. | Conservato. |
| Visibilità/focus | Nel callback controllano solo la scadenza della sessione già verificata. Nell'app il ritorno visibile controlla lo scheduler Auth, che può passare dal lifecycle; nei servizi motion cancella solo effetti visivi. | Nessuna cancellazione incondizionata del verifier sulla semplice visibilità. |
| Service Worker/update | Allowlist shell, callback/API non intercettati; update alla ripresa non forza attivazione o reload e non accede al sessionStorage. | Nessuna causa diretta; modificata solo la versione cache. |

### Correzione circoscritta

Un callback senza codice è ora `callback-empty`; input ambiguo/malformato resta rifiutato con callback-invalid. Rimangono controllo di origine/percorso, scrub, form nascosto e **nessuno scambio Auth** per entrambi. La richiesta locale preesistente non viene più cancellata da questi input non accettati. Il controller ricorda il rifiuto prima del consumo e non cancella quel verifier tramite pagehide, ritorno o una successiva pulizia della pagina terminata. Il nuovo testo comunica che nessuna verifica è iniziata e che l'eventuale richiesta locale è conservata.

La regola precedente di eliminazione del verifier anche su input non valido è superata soltanto per questo ramo: conservare una richiesta in corso non autorizza il link respinto, non aggira la verifica Supabase, non ne prolunga la scadenza e non rimette in uso un verifier consumato. Annullamento esplicito in Account, cancellazione prima dell'avvio e durante un callback valido, nuovo invio, errori invio, scadenza/malformazione del record e consumo monouso restano quelli esistenti. Nessuna modifica a Account/lifecycle, trasferimento fra schede, localStorage o persistenza ampliata.

Cache **v68, 55 risorse**, stesse dipendenze/strategia di aggiornamento. Modificati parser callback, sola guardia di pulizia nel controller, allowlist diagnostica per callback-empty, test e documenti. Fonte motion consultata; nessun movimento o parametro cambiato.

### Riproduttori e regressioni predisposti, non eseguiti

- Due storage: invio riuscito nell'originale, codice respinto nell'altro senza alterare l'originale, ritorno senza codice nell'originale ora non distruttivo. Un test separato copre il link ambiguo nell'originale.
- Parser: callback vuoto/malformato ripulito e rifiutato, verifier non rilasciato né cancellato; callback valido successivo ancora monouso. Le vecchie asserzioni di cancellazione su input invalido sono aggiornate al contratto corretto.
- Controller: pagehide, ritorno e cleanup ripetuti dopo il rifiuto non eliminano la richiesta; due pagine separate non cancellano a vicenda. Entry reale composta con DOM/trasporto controllati copre i binding focus, visibilitychange e pagehide senza richieste Auth per il callback vuoto.
- Regressioni su esplicito cancel dal lifecycle dopo il ritorno, nuovo invio e reset della diagnostica, scadenza e consumo monouso. Conservati i casi già presenti su annullamento di sessioni valide/pendenti e risposte tardive.

**Nessun test, build, controllo sintattico, server o browser eseguito; nessuna email inviata; nessun commit/push.** I riproduttori sono codice di test da eseguire a cura dell'utente, non una riproduzione già verificata. Output dist-pages non rigenerato. La correzione non risolve l'apertura del link in un contesto privo del verifier e non recupera il valore già cancellato dalla v67. Dopo verifica automatica e futuro deploy, provare senza nuove email l'apertura diretta/ritorno dalla pagina recovery: una richiesta ancora valida deve restare tale, con callback-empty. Un recupero reale completo richiede successivamente un link nuovo e il contesto corretto, senza bypass/reload forzati.
