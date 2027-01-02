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
| `src/services/cloud-session-storage.js` (v79) | LocalStorage della sola sessione Auth ordinaria, attivato dal bootstrap cloud | Credenziali e marker di sessione separati dai dati dei calendari; contratto, rischi e limiti al §49. Non è un accesso diretto a `src/services/storage.js` |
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

## 28. Primo microintervento scritture — rinomina atomica isolata, verifiche pendenti

Perimetro autorizzato: sola rinomina server e relativi test. Branch iniziale `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d`, working tree pulito. Le cinque migrazioni applicate non cambiano. La nuova `20261222000600_calendar_rename.sql` è predisposta e non applicata; nessun test, build, controllo sintattico, server, browser, dry-run o comando remoto eseguito. Nessun account o fixture creato, nessuna email inviata. Non cambia l'applicazione: adattatore cloud di sola lettura, blocco delle mutazioni, IndexedDB, recupero v68, UI e cache restano invariati.

### Contratto server

- `rename_calendar(p_operation_id uuid, p_calendar_id uuid, p_expected_revision bigint, p_name text) -> jsonb`. Solo `authenticated` dispone di EXECUTE; l'identità deriva da `auth.uid()` e dalle claim, mai da un argomento autore. Per un tentativo nuovo serve essere il proprietario attuale di un calendario attivo. Editor, lettore, estraneo, anonimo e service_role non ricevono un percorso di rinomina. La funzione è SECURITY DEFINER, proprietario postgres, VOLATILE, search_path vuoto; tutte le relazioni sono qualificate. Non cambia RLS né concede scritture dirette.
- Validazione: UUID e revisione non nulli, revisione intera nell'intervallo sicuro 0..9007199254740991, nome non nullo, trim JavaScript già presente nello schema e lunghezza PostgreSQL 1..60. Restano i vincoli esistenti: unicità fra calendari attivi dello stesso proprietario, confronto case-insensitive e accent-sensitive, chiave NFC. Non si introduce una nuova normalizzazione locale. Un diverso nome visualizzato per maiuscole o composizione Unicode conta come cambiamento; la sola rimozione degli spazi esterni no.
- Lock transazionali in ordine: advisory per coppia autore/operazione, advisory per catalogo del proprietario, riga calendario FOR UPDATE. I primi due usano chiavi hash separate; una collisione può aggiungere attesa ma non sostituisce le verifiche esatte. Proprietà, tombstone e revisione sono controllati sulla riga acquisita. I futuri percorsi di scrittura dovranno rispettare lo stesso ordine: questa migrazione non implementa salvataggio, creazione, trasferimento o cancellazione.
- Una revisione obsoleta fallisce anche se il nome proposto coincide. Con revisione corretta, un nome identico non aggiorna riga, timestamp o revisione; un nome diverso incrementa una volta la revisione e aggiorna updated_at. Origine, access_revision, membri, tipologie e turni restano invariati. Al limite massimo, il no-op è ammesso ma un incremento è rifiutato.
- Il server calcola SHA-256 della rappresentazione JSONB di versione contratto 1, tipo rename-calendar, calendario, revisione attesa e nome dopo trim. Non accetta impronte del client. Lo stesso payload canonico include quindi anche revisione e destinazione; gli spazi esterni equivalenti non identificano un nuovo tentativo.
- UPDATE e INSERT della ricevuta sono nella stessa transazione. Anche `changed:false` produce una ricevuta. Errori di validazione, conflitto o inserimento ricevuta non lasciano una rinomina parziale. Il risultato contiene **esattamente** `{ok:true, changed:boolean, revision:number}`. Un nuovo CHECK limita a questi campi soltanto le ricevute rename-calendar; non riscrive né estende gli altri tipi di operazione. Ricevute di rinomina preesistenti incompatibili fanno fallire la migrazione.

### Idempotenza, perdita della risposta e revoca

La chiave primaria rimane autore/operation_id. Dopo il lock dell'operazione si cerca prima la ricevuta: stesso tipo, calendario e impronta restituiscono il risultato storico senza leggere la riga corrente; un riuso diverso fallisce. Non si riesegue una scrittura dopo un commit già registrato. Per riprovare lo stesso tentativo occorrono ID, revisione attesa e payload originari; modificarli richiede una nuova operazione.

`read_calendar_operation_receipt(p_operation_id uuid)` è SECURITY INVOKER, usa RLS e filtra l'autore autenticato. Per una propria rinomina restituisce `{operationId, calendarId, operationKind, result}`; negli altri casi null. Non espone payload_hash, nome, snapshot, stato attuale dei permessi o revisione corrente. Un null durante una richiesta in corso non prova un rollback: riprovare con lo stesso ID/payload conserva l'idempotenza. L'assenza del calendario non autorizza una nuova operazione.

Dopo la perdita dell'accesso, il vecchio autore può ottenere solo l'esito storico già registrato. La revisione nella ricevuta è quella del commit passato, non una conferma dello stato attuale. Le fixture modellano la perdita della proprietà tramite intervento amministrativo sintetico: non viene introdotta una funzione di trasferimento. La revoca di un membro non basta a revocare il proprietario. La cancellazione definitiva delle ricevute e il contratto tombstone restano aperti: nessun purge, scadenza, nuova cancellazione o contenuto di calendario aggiunto alle ricevute.

### Errori del contratto

| SQLSTATE | Messaggio | Significato |
| --- | --- | --- |
| 42501 | session-required | Identità/claim richieste assenti; anonimo e ruoli senza grant sono respinti prima del corpo RPC. |
| 42501 | calendar-unavailable | Calendario assente, tombstone o chiamante non proprietario attuale; nessun dettaglio distintivo. |
| 22023 | invalid-rename-input / invalid-calendar-name | Parametri non validi secondo il contratto. Tipi non convertibili possono essere respinti prima del corpo RPC. |
| PT409 | operation-id-reused | ID già associato a tipo, destinazione o payload diverso. |
| PT409 | calendar-revision-conflict | Revisione attesa diversa da quella acquisita sotto lock. |
| PT409 | calendar-name-conflict | Collisione nell'unicità del proprietario; dettagli dell'indice non restituiti. |
| 22003 | calendar-revision-exhausted | Incremento oltre l'intervallo sicuro. |

I conflitti PT409 sono destinati a HTTP 409 in PostgREST; questa corrispondenza è oggetto dei test Data API ancora da eseguire. Errori infrastrutturali non sono convertiti in successi o ritentati automaticamente. I controlli finali della migrazione verificano EXECUTE effettivo, inclusi PUBLIC e privilegi ereditati, e assenza di scritture dirette su tabelle/colonne per i ruoli API; anomalie causano rollback anziché modificare ruoli superiori.

### Copertura predisposta e limiti

`supabase/tests/006_calendar_rename.sql`: ruoli, grant, revisione, no-op, replay, riuso ID, collisioni, invarianti di dati/origine, limiti input/revisione, rollback dopo errore nell'inserimento ricevuta, minimizzazione e accesso storico dopo perdita della proprietà. Integrato nel runner PGlite e in run.sql, con fixture e rollback. Il runner locale ammette la selezione del solo file nuovo, applicando comunque tutte le migrazioni in memoria.

`supabase/tests/support/rename-api-cases.mjs`: JWT ordinari per proprietario/editor/lettore/estraneo, anonimo, esiti HTTP, collisioni, ricevute, duplicati, perdita di accesso, scritture dirette negate e pulizia delle fixture dedicate. Il runner esistente riusa quattro account sintetici già confermati, senza email; credenziali solo in memoria. `--rename-only` esegue il sottoinsieme pertinente, senza selettore esegue anche le regressioni precedenti. Il preflight richiede le sei migrazioni prima di creare account: fino alla futura applicazione autorizzata della sesta il collaudo reale si ferma.

Le due richieste HTTP parallele con revisione uguale devono produrre un successo e un conflitto; due duplicati devono restituire un solo esito e una sola ricevuta. Non c'è una barriera che garantisca sovrapposizione sui lock: non sono una prova deterministica di contesa. PGlite è sequenziale e non sostituisce due connessioni PostgreSQL reali. La revoca durante l'attesa del lock, timeout/deadlock e un'interruzione reale della risposta restano prove ulteriori; il caso risposta persa ignora un esito riuscito senza simulare un guasto di rete. Il trasferimento sintetico è sequenziale. Il controllo della proprietà dopo FOR UPDATE è il presidio implementato, non una prova già eseguita.

Comandi PowerShell, risultato atteso del dry-run e precondizioni del runner reale in `supabase/README.md`, sezione «Rinomina atomica isolata». Attesa revisione dell'utente prima di qualsiasi esecuzione remota. Nessun conteggio di test superati dichiarato; nessun commit/push Git.

## 29. Validatori server privati — blocco 1 tipologie e riferimenti, verifiche pendenti

### Stato e perimetro

Prima di intervenire: branch `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d`. Presenti e conservate le modifiche locali del precedente intervento di rinomina: piano, README, runner SQL/Data API, migrazione 006 e relativi test. Nessuna modifica alle migrazioni 001–006 o alla RPC di rinomina in questo incarico.

Esito della rinomina comunicato dall'utente: **1074 test applicativi, 510 controlli SQL locali e 355 controlli Data API reali superati**, fixture rimosse, migrazioni 001–006 allineate. Questo aggiorna lo stato di verifica pendente del §28: non è un'esecuzione dell'assistente né prova i casi di contesa deterministica rimasti aperti.

La migrazione `20261222000700_snapshot_type_validation.sql` prepara una sola funzione privata, senza salvataggio, accesso al database applicativo o nuova RPC pubblica. Nessuna esecuzione di test, build, controllo sintattico o migrazione remota; nessun account/fixture remoto creato. UI, IndexedDB, recupero v68 e Service Worker invariati.

### Confronto delle regole effettive prima dell'implementazione

| Ambito e fonte locale | Comportamento locale | Schema SQL esistente / conseguenza server |
| --- | --- | --- |
| `storage.js`, `validateCalendarSnapshot` e `saveCalendarState` | Richiede mappa turni e array tipologie, non valida ogni contenuto. Non va assunto come validatore completo. | Tabelle normalizzate impongono NOT NULL, CHECK, PK e FK; non equivalgono a una validazione del JSON. |
| `type-utils.js`, `isUsableTypeRecord`; `type-diagnostics.js`, `diagnoseTypeData` | Oggetto; id/code/description stringhe non vuote dopo trim JS; colore #RRGGBB; archived opzionale, se presente booleano. Campo assente significa attivo senza aggiungerlo all'oggetto. Nessun massimo per stringhe o numero tipologie. Campi aggiuntivi conservati dai percorsi di copia. | `shift_types` impone testi non vuoti con trim_js, stesso formato colore e archived booleano default false. Nessun massimo per id/code/description. La funzione privata verifica i campi senza inserire default, cambiare maiuscole, trim o contenuto. |
| Identificativi tipologie | Duplicati esatti vietati anche fra attive e archiviate; ID legacy testuali ammessi. ID con spazi non vengono riscritti, confronti case-sensitive. | PK calendar_id/id; validazione JSON prima dell'inserimento necessaria per non lasciare la scoperta al vincolo. Nessuna conversione a UUID. |
| Sigle attive | `normalizeTypeCode` usa trim e toLowerCase, senza NFC; solo archived:true esclude dalla verifica. Sigle storiche archiviate possono ripetersi. | `code_key` usa trim_js e lower con collation unicode_case; indice unico solo sulle attive. Riutilizzato lo stesso confronto, senza importare il criterio accent-insensitive o NFC dei nomi calendario. I confronti ICU/JS esistenti sono un campione, non una dimostrazione per ogni versione Unicode. |
| Riferimenti | Diagnostica segnala typeId non valido, mancante o ambiguo. Riferimenti storici a tipi archiviati sono validi; nuovi turni usano tipi attivi e Modifica può conservare il tipo storico attuale. | FK composta impedisce riferimenti a tipi di un altro calendario o assenti; non esclude archiviati. Il blocco 1 risolve solo contro il catalogo proposto completo, non contro righe attuali. La distinzione nuovo/storico richiederà confronto con lo stato precedente. |
| Forma turni e legacy | `normalizeShifts` converte stringhe, assegna ID legacy, inferisce kind e rollover, rimuove endDate uguale al giorno. `diagnoseTypeData` da solo salta giornate non array e voci non oggetto. | Il server privato non esegue queste riparazioni: per poter controllare tutti i riferimenti richiede mappa, giornate array, voci oggetto e typeId stringa. Non valida ancora gli altri campi del turno. |
| Date e orari, `getShiftInterval` | Date esatte YYYY-MM-DD realmente esistenti, compreso anno 0000; orari HH:mm 00:00..23:59; estremi diversi, durata >0 e <24h. EndDate assente inferito se notte, esplicito coerente, nessuna conversione di fuso. | `shifts.day` ammette 0001..9999; time SQL può accettare rappresentazioni non canoniche prima dei CHECK. Intervallo richiede end_day esplicito, minuti interi, niente 24:00 e durata positiva <24h entro il giorno successivo. Il parser server futuro dovrà rifiutare rappresentazioni malformate prima dei cast, senza reinterpretarle. Differenza anno 0000 già esistente, non corretta qui. |
| Ordine | Array di tipologie e voci del giorno mantengono l'ordine; Inserimento aggiunge alla coda, non ordina cronologicamente. Mappa giorni non è un array. | `position` integer non negativo; snapshot legge tipologie per position/id e voci per position/id. Il validatore non ordina: futura proiezione deve ricavare position dall'indice dell'array, non da ordinamento per orario o da campi arbitrari. JSONB non conserva l'ordine delle chiavi dell'oggetto giorni. |
| Sovrapposizioni, `findShiftConflicts` e controller | Intervalli semiaperti: adiacenza ammessa, all-day occupa la giornata, notti confrontate anche fra giorni/mesi/anni. La modifica esclude se stessa. Sovrapposizioni storiche non coinvolte dal candidato restano intatte; Inserimento verifica ogni nuova voce anche contro la bozza. | Nessun vincolo SQL globale sulle sovrapposizioni; occorre confronto server di vecchio e nuovo snapshot per preservare questa distinzione. Non introdotto un divieto indiscriminato in questo blocco. |
| Versioni, `edit-config.js`, `saveType` | Modifica di tipologia usata: archivio precedente e nuovo ID; inutilizzata: aggiornamento sul posto. Eliminazione solo inutilizzata; riattivazione verifica sigla. | FK RESTRICT impedisce eliminazione se referenziata, ma non vieta l'UPDATE dei dati di una versione usata. Regola temporale da implementare separatamente contro il vecchio snapshot, non deducibile dal solo catalogo proposto. |
| Backup, `backup-preview.js` | 20 MiB sul file UTF-8 prima del parsing; tipologie anche incomplete e riferimenti mancanti segnalati; normalizzazione legacy esplicita. | Import cloud rigoroso già deciso; il limite del file multi-calendario non è un limite approvato dello snapshot JSON di salvataggio. Non trasferito automaticamente al validatore. |

### Unica parte implementata

`turni_private.validate_snapshot_type_data(p_shift_types jsonb, p_shifts jsonb) -> void` controlla il catalogo proposto e la chiusura dei riferimenti typeId. Non legge calendari o tabelle: non verifica ruoli, revisioni o immutabilità delle versioni. Non scrive, non restituisce una versione normalizzata, non converte valori JSON in stringhe per farli accettare. SQL NULL e JSON null sono rifiutati, non trattati come vuoto. Catalogo e mappa vuoti sono ammessi; giornate vuote non richiedono tipologie.

Controlli catalogo: array, record oggetto, id/code/description stringhe non blank con trim JS già esistente, colore secondo il CHECK SQL esistente, archived booleano solo se presente. IDs duplicati esatti e sigle attive duplicate dopo trim/lower sono errori. Riferimenti ripetuti sono ammessi perché più turni possono usare lo stesso tipo; il controllo dei duplicati degli ID turno resta al blocco successivo. I tipi archiviati sono referenziabili. Non sono introdotti minimi di tipologie attive, lunghezze massime, numero massimo di turni/tipi o dimensioni del payload.

Gli spazi e i caratteri Unicode dell'ID sono conservati: `" M "` non corrisponde a `"M"`. Trim/lower si usano solo per verificare non-vuoto e unicità delle sigle, non per riscrivere il payload. Archived assente è considerato attivo soltanto nel confronto delle sigle; non viene aggiunto al JSON. Le proprietà aggiuntive, già tollerate dai predicati locali, non sono mutate né persistite dal validatore; la funzione non costituisce un'approvazione del loro futuro mapping SQL.

Ogni errore di questo blocco usa SQLSTATE 22023 con solo un codice statico: invalid-types-collection, invalid-shifts-map, invalid-type-record, invalid-type-id/code/description/color/archived, duplicate-type-id, duplicate-active-type-code, invalid-shift-day-entries, invalid-shift-reference-record, invalid-type-reference, orphan-type-reference. Nessun valore del payload viene riportato nel messaggio. Non sono aggiunti indici o modificati i vincoli delle tabelle.

Funzione IMMUTABLE, SECURITY INVOKER, proprietario postgres, search_path vuoto; EXECUTE revocato a PUBLIC, anon, authenticated e service_role, con controllo dei privilegi effettivi inclusi quelli ereditati. Authenticated conserva USAGE dello schema per gli helper RLS preesistenti: la nuova funzione rimane non eseguibile. Nessun wrapper public, nessun cambiamento alla lista schemi Data API. La futura RPC privilegiata dovrà invocare tutti i blocchi e verificare da sé identità, permessi, revisione e transazione.

### Sequenza successiva e decisioni aperte

1. **Questo incarico:** catalogo e riferimenti. Verifiche SQL del blocco isolate; nessun salvataggio disponibile.
2. **Prossimo blocco proposto, non implementato:** struttura completa delle voci, ID turno univoci nell'intero calendario, date/orari canonici, durata/rollover e proiezione dell'ordine senza riparazioni. Prima fissare il trattamento cloud dell'anno 0000 e i confini estremi del calendario: non estendere il range SQL o restringere il locale automaticamente.
3. **Blocco successivo proposto:** differenze vecchio/nuovo snapshot, immutabilità/versioni delle tipologie usate, riferimenti archiviati nuovi rispetto a storici, sovrapposizioni delle sole nuove/modificate voci coerenti con il locale. Chiarire esplicitamente il trattamento delle anomalie storiche eventualmente già presenti: la decisione import rigoroso non autorizza da sola a riscrivere dati o cambiare il controllo locale.
4. **Solo dopo:** RPC pubblica atomica con autorizzazione, lock/revisione, idempotenza/ricevuta, mapping righe e adattatore isolato, su incarico distinto. Prima del rilascio misurare e approvare limiti del payload e tempi operativi; definire rifiuto o conservazione delle proprietà extra senza scarto silenzioso. Nessuna soglia arbitraria introdotta qui.

Il catalogo proposto completo è intenzionalmente l'unica fonte dei riferimenti. Non si accetta un typeId solo perché esiste attualmente nel database: ciò maschererebbe un tipo omesso dallo snapshot. Un esito positivo del blocco 1 NON autorizza un turno temporalmente malformato o una riscrittura di dati storici: mancano ancora gli altri validatori e non c'è una RPC che consumi questo esito.

### Test predisposti e modalità di verifica

`supabase/tests/007_snapshot_type_validation.sql` copre valori validi, cataloghi/giornate vuoti, archived opzionale, riferimenti storici/ripetuti, case/spazi/Unicode, nessuna NFC aggiunta alle sigle, ordine e input invariati; campi mancanti/null/non stringa, blank Unicode, colori non conformi, duplicati, riferimenti assenti/ambigui e legacy non normalizzato. Verifica metadati e privilegi effettivi ed esecuzioni negate ai ruoli API. Un errore dopo una scrittura sintetica del chiamante verifica il rollback della sottotransazione e l'assenza di cambiamenti a dati/ricevute.

Registrato in `supabase/tests/run.sql`; il runner PGlite esistente scopre automaticamente 007 e consente selezione mirata. Aggiunto anche il confronto del validatore effettivo con trim/toLowerCase JavaScript sulle 16 coppie Unicode già presenti, oltre ai confronti SQL esistenti: nessuna nuova dipendenza. Runner Data API della rinomina conservato. Nessun test eseguito dall'assistente: nuovi conteggi e compatibilità locale/remota da confermare dall'utente. PGlite non prova configurazione degli schemi esposti da PostgREST o autenticazione JWT reale. Il blocco non introduce concorrenza o scritture, quindi non estende le prove di lock della rinomina. La funzione privata non è un endpoint Data API da collaudare con una RPC pubblica provvisoria.

Comandi in `supabase/README.md`, sezione «Validatori privati, blocco 1». Dry-run atteso: solo 20261222000700_snapshot_type_validation.sql su turni-dev/duksuhxqrdbzqojnbjku, dato l'allineamento 001–006 comunicato. Nessun push remoto, commit o push Git in questo incarico; fermarsi per la verifica dell'utente.

## 30. Validatori server privati — date e intervalli, verifiche pendenti

### Stato e perimetro

Branch verificato `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d`. Le modifiche locali dei precedenti interventi sono conservate, incluse migrazioni 006/007 e test. Nessuna modifica alle migrazioni già applicate o alle RPC esistenti. L'utente riferisce **619 controlli SQL locali, 1074 test applicativi e 357 controlli Data API reali superati**, fixture rimosse, 001–007 applicate e allineate su turni-dev. Questo aggiorna lo stato pendente del §29, non certifica prove ulteriori non confermate e non è una nuova esecuzione dell'assistente.

L'incarico implementa soltanto il blocco temporale in `20261222000800_shift_interval_validation.sql`. Nessun salvataggio pubblico, scrittura, controllo di sovrapposizioni fra turni o confronto delle versioni delle tipologie. UI, persistenza locale, recupero password e cache invariati. Nessun test, build, controllo sintattico o operazione remota eseguito; nessun account/fixture remota creato. Nessun commit o push.

### Confronto preciso con locale e schema applicato

Fonti esaminate: `src/services/shift-utils.js`, funzioni validDate, nextDate, dateStart, getShiftInterval e intervalsOverlap; `supabase/migrations/20261222000100_calendar_schema.sql`, tabella shifts e CHECK shifts_interval. Il normalizzatore legacy non è il contratto di accettazione del server.

| Aspetto | Locale effettivo | Schema SQL e contratto del nuovo blocco |
| --- | --- | --- |
| Data civile | validDate richiede YYYY-MM-DD e verifica componenti nel calendario UTC, accettando anche 0000. Nessuna conversione di fuso per gli intervalli. | day è vincolato 0001-01-01..9999-12-31. Decisione esplicita dell'utente: **anno 0000 rifiutato nel cloud**, senza cambiare JS o migrazioni precedenti. Il parser verifica lunghezza, cifre ASCII e calendario con make_date prima di costruire un valore; non usa cast permissivi di testo a date. |
| Date inesistenti | Rifiutate tramite confronto dei componenti, comprese regole gregoriane dei bisestili. | Rifiutate anche per giornate vuote e per endDate esplicito: niente correzioni automatiche di giorno/mese. 2000 bisestile, 1900 non bisestile. |
| Orari | HH:mm, minuti 00..59 e ore 00..23; getShiftInterval non ammette estremi uguali. | Il tipo time può interpretare formati permissivi; il CHECK SQL vieta 24:00 e secondi non zero. Il validatore controlla prima forma esatta di cinque caratteri e tipo JSON stringa, poi usa make_time, senza cast permissivi. Rifiuta secondi anche zero, spazi, suffissi di fuso, newline e cifre non ASCII. Nessun trim silenzioso. |
| Notte con endDate omesso | Solo endTime precedente a startTime determina il giorno successivo; altrimenti fine nello stesso giorno. | Le righe SQL richiedono end_day per timed. Il calcolo privato deriva il termine dell'intervallo con la medesima regola, senza aggiungere endDate al JSON. La futura proiezione sulle righe dovrà usare questa semantica esplicita. |
| endDate presente | Deve essere data valida; null non equivale ad assenza. Fine prima dell'inizio rifiutata; notte deve finire il giorno successivo. | end_day fra day e day+1, entro 9999-12-31. Il parser rifiuta JSON null, valori non stringa e date fuori range. Nessuna rimozione dell'endDate uguale al giorno: il valore di input resta invariato. |
| Durata timed | Maggiore di zero e inferiore a 24 ore; intervalli con orari uguali rifiutati anche se dichiarati il giorno successivo. | Stessi limiti del CHECK SQL: da un minuto a 1439 minuti con risoluzione al minuto. Zero, 24 ore e durata superiore rifiutati. Nessuna tolleranza o durata massima ulteriore. |
| all-day | getShiftInterval restituisce una giornata intera e ignora eventuali campi orari aggiuntivi. | Lo schema richiede start_time/end_time/end_day NULL. Il nuovo blocco accetta campi assenti o JSON null; **rifiuta valori non nulli anziché ignorarli**. L'intervallo all-day dura un giorno civile: il limite <24h riguarda solo timed, come nei due contratti esistenti. |
| Estremi e fuso | Intervalli semiaperti: start incluso, end escluso; UTC è soltanto asse numerico per date/orari civili. | tsrange di timestamp senza fuso con estremi [). Nessun timestamptz, DateStyle, fuso sessione o ora legale cambia la durata civile. Non si introduce qui alcun fuso del luogo di lavoro. |
| Sovrapposizioni | intervalsOverlap usa startA < endB e startB < endA; estremi adiacenti non confliggono. findShiftConflicts considera altri turni rispetto al candidato. | Il nuovo blocco produce intervalli [) ma non confronta turni. Due turni sovrapposti possono superare il solo controllo temporale; manca volutamente il blocco di confronto successivo. |

### Funzioni del solo blocco temporale

- `turni_private.parse_shift_civil_date(text) -> date`: parser rigoroso riutilizzato per chiave giorno e data finale. Campo SQL NULL, anno 0000, anni fuori range e testo non canonico producono 22023 / invalid-shift-date. Gli errori di make_date sono convertiti nello stesso codice senza esporre il payload.
- `turni_private.validated_shift_interval(text, jsonb) -> tsrange`: data iniziale, oggetto turno, kind esplicito all-day/timed, orari e termine. Restituisce soltanto un intervallo calcolato, non uno snapshot riscritto. Non verifica id, typeId, catalogo, ordine o autorizzazione. Codici statici 22023: invalid-shift-date, invalid-shift-record, invalid-shift-kind, invalid-shift-time, invalid-shift-duration, unexpected-all-day-time.
- `turni_private.validate_snapshot_intervals(jsonb) -> void`: richiede mappa oggetto, date valide anche per giornate vuote, array per giornata e intervallo valido per ogni voce. Codici ulteriori invalid-shifts-map / invalid-shift-day-entries. Non salta voci malformate e non effettua normalizzazione legacy o controlli fra due voci.

Tutte sono IMMUTABLE, SECURITY INVOKER, di proprietà postgres, search_path vuoto; SQL NULL è rifiutato esplicitamente, non escluso tramite STRICT. EXECUTE revocato a PUBLIC, anon, authenticated e service_role. La migrazione verifica anche privilegi effettivi ereditati e ACL PUBLIC, fallendo se incongruenti. USAGE esistente di authenticated per gli helper RLS preservato; nessun wrapper public, grant a client o modifica alle impostazioni degli schemi Data API.

### Confini documentati

Il primo giorno accettato è 0001-01-01, l'ultimo 9999-12-31. Un turno timed del giorno finale può terminare solo entro quel giorno: il rollover implicito oltre il limite è rifiutato, così come endDate fuori range. Un all-day del 9999-12-31 rimane invece valido, coerentemente con lo schema: il suo estremo esclusivo **puramente computazionale** è 10000-01-01, rappresentabile da timestamp PostgreSQL. Non viene accettato come data di input, salvato come day/end_day o aggiunto al JSON. I test distinguono questo confine da un'estensione del dominio dei dati.

Precisione al minuto per timed, durata positiva fino a 1439 minuti; all-day esattamente una giornata civile. Nessuna soglia arbitraria per numero di voci o dimensioni del payload. EndDate assente resta assente, quello esplicito resta esplicito. Array e proprietà aggiuntive rimangono invariati; non si decide ancora il loro futuro mapping di persistenza. Le funzioni non ordinano, non generano ID e non completano stringhe legacy.

Il controllo <24h e la relazione fra fine e inizio, applicati insieme, ammettono soltanto una fine nello stesso giorno o il rollover notturno corretto. La costruzione di tsrange senza fuso evita che cambio ora legale o fuso sessione producano durate diverse: l'eventuale calcolo di ore effettivamente trascorse richiederebbe una specifica distinta.

### Test predisposti e passi successivi

`supabase/tests/008_shift_interval_validation.sql` copre giorno/orario canonici, termine esplicito e inferito, notte, mese/anno/bisestile, anni iniziali, data finale, durata minima/massima, zero/24h/oltre, date impossibili e anno 0000, formati locali e testo non canonico, tipi JSON errati, all-day con campi null o non null, intervalli semiaperti e adiacenti, indipendenza da DateStyle/fuso/DST. Verifica input e ordine invariati, campo endDate omesso non aggiunto, mappa vuota/giornate vuote, tutte le voci controllate, ruoli API esclusi e rollback di una scrittura sintetica del chiamante in caso di errore.

Registrato in `supabase/tests/run.sql`; il runner PGlite esistente scopre automaticamente 008 e ne permette la selezione mirata, applicando tutte le migrazioni nel database in memoria. Nessuna modifica necessaria al runner Data API o all'app. I test nuovi non sono stati eseguiti: compatibilità e nuovi conteggi restano da confermare dall'utente. Nessun test JWT reale o configurazione PostgREST verificato in questo incarico; il SQL controlla privilegi effettivi e chiamate negate, senza endpoint pubblico provvisorio.

Restano separati: identificativi/forma completa dello snapshot e proiezione dell'ordine; confronto delle versioni delle tipologie e dei riferimenti storici/nuovi; sovrapposizioni nel confronto vecchio/nuovo snapshot; infine eventuale RPC atomica autorizzata. Il superamento dei blocchi privati 007 e 008 da solo non autorizza alcuna scrittura e non è ancora una validazione completa dello snapshot.

Comandi in `supabase/README.md`, sezione «Date e intervalli privati». Dry-run atteso: soltanto 20261222000800_shift_interval_validation.sql su turni-dev / duksuhxqrdbzqojnbjku, dato l'allineamento 001–007 riferito. Nessuna operazione remota eseguita; fermarsi per la verifica dell'utente.

## 31. Validatori server privati — identità e ordine dei turni, verifiche pendenti

### Stato e perimetro

Branch verificato `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d`. Le modifiche locali preesistenti sono conservate, incluse migrazioni 006–008, test e runner. Nessuna modifica alle migrazioni applicate o alle RPC esistenti. L'utente riferisce **745 controlli SQL locali, 1074 test applicativi e 357 controlli Data API reali superati** per la 008 e migrazioni 001–008 allineate su turni-dev: il §30 passa da verifica pendente a collaudo positivo riferito dall'utente. Non sono nuove esecuzioni dell'assistente né conferme di prove non riportate.

L'incarico implementa soltanto il blocco privato di identità e ordine in `20261222000900_shift_identity_order_validation.sql`. Nessuna RPC di salvataggio, confronto del vecchio snapshot, controllo delle sovrapposizioni o delle versioni. Nessun cambiamento a UI, IndexedDB, recupero o cache. Nessun test, build, controllo sintattico o operazione remota eseguito; nessun account/fixture remoto creato, commit o push.

### Confronto delle regole effettive

| Aspetto | Fonti e comportamento locale | Schema SQL e contratto del nuovo blocco |
| --- | --- | --- |
| ID turno | `shift-utils.js`, normalizeEntry/normalizeShifts: stringa non blank dopo trim, confronto esatto; ID legacy testuali mantenuti. Il normalizzatore può generare ID solo quando mancano nel percorso legacy. | `shifts.id` testo non blank con trim_js, PK calendar_id/id. Il cloud rifiuta ID assente, null, non stringa o blank senza generarlo, trasformarlo in UUID, tagliarlo o cambiarne Unicode/case. Nessun massimo arbitrario per lunghezza ID. |
| Unicità | normalizeShifts rileva duplicati nell'intero calendario; `manual.js`, completeManual, controlla existingIds e pendingIds prima del salvataggio, anche fra date diverse. | Unicità globale delle voci nello snapshot proposto, non solo nella giornata. Nessuna ricerca sul database: lo stesso ID in un altro calendario o in una chiamata indipendente non è una collisione; identificare i dati vecchi/nuovi è compito di un blocco successivo. |
| Associazione alla data | La chiave della mappa state.shifts è la giornata. L'ID è opaco: anche un ID legacy con una vecchia data incorporata non sostituisce la chiave. Modifica usa editDateKey/editEntryId per ritrovare la voce. | `shifts.day` è colonna distinta dall'ID. Il blocco deriva day solo dalla chiave, validata dal parser privato della 008, senza leggere una data dall'ID o dagli orari. Anche giornate vuote devono avere una data valida. |
| typeId | Identifica esattamente il tipo; più turni possono usare lo stesso tipo. Storico archiviato leggibile; nuovi utilizzi e versioni richiedono confronto temporale separato. | FK calendar_id/type_id e blocco 007. Il nuovo blocco **chiama** validate_snapshot_type_data sul catalogo proposto completo: niente duplicazione o indebolimento di riferimenti/archiviati/sigle. Non recupera riferimenti mancanti dal database. |
| Ordine delle voci | Gli array per giornata mantengono l'ordine; Inserimento aggiunge alla coda. Nessun ordinamento implicito per ora o ID. | position integer non negativo; read_calendar_snapshot legge per position/id. Il nuovo blocco deriva posizioni contigue 0..n-1 con WITH ORDINALITY, ripartendo da zero ogni giorno. Le posizioni univoche prodotte evitano il tie-break per ID nel futuro inserimento. Nessun ordinamento delle voci per ID, orario o tipo. |
| Strutture ambigue | La forma canonica non ha campi day/date/position nelle singole voci. I percorsi di copia possono conservare proprietà aggiuntive, ma non costituiscono un contratto di mapping SQL. | Campi day, date o position nella voce vengono rifiutati, anche se null o uguali alla fonte canonica, anziché scartati o usati per correggere la chiave/array. Restano una sola fonte per la data e una per l'ordine. Oggetti con indici come proprietà non vengono convertiti in array; stringhe legacy non vengono normalizzate. |
| Giorni vuoti e ordine dei giorni | Mappa giorni, non un elenco ordinato di giornate. | Una giornata vuota genera zero righe, senza una nuova riga segnaposto. JSONB non conserva l'ordine delle chiavi; nessun significato applicativo viene attribuito a tale ordine. La proiezione presenta giorni in ordine e conserva la posizione delle voci; i consumatori SQL devono specificare ORDER BY day,position quando aggregano. |

### Unico blocco implementato

`turni_private.validated_snapshot_shift_layout(p_shift_types jsonb, p_shifts jsonb)` restituisce una tabella **soltanto** con `(id text, day date, type_id text, position integer)`. È una proiezione di identità/ordine, non uno snapshot normalizzato o una riga completa da salvare: kind, orari e campi extra non vengono riscritti, persi dall'input o validati da questa proiezione. La loro mancata presenza nell'output a quattro colonne è esplicita e non autorizza una futura perdita silenziosa durante il salvataggio.

Prima di produrre righe chiama il blocco 007 per catalogo/riferimenti e forma generale. Poi valida date con parse_shift_civil_date della 008, ID stringa non blank e assenza di fonti alternative day/date/position; infine verifica gli ID duplicati con confronto esatto C nell'intera mappa. Solo dopo l'intera validazione restituisce il layout. Non esiste un percorso che produca un layout parzialmente accettato dopo un errore. Non richiama validate_snapshot_intervals: il futuro salvataggio dovrà invocare anche il blocco temporale completo.

Codici aggiunti: SQLSTATE 22023 con messaggio statico invalid-shift-id, duplicate-shift-id o ambiguous-shift-layout. Restano i codici esistenti della 007 e del parser date della 008 per errori nei rispettivi ambiti, senza riportare payload, nomi o identificativi nei messaggi. SQL NULL non diventa un risultato vuoto. ID con spazi esterni o maiuscole diverse rimangono stringhe distinte; riferimenti typeId ripetuti sono consentiti. Nessuna soglia arbitraria per dimensioni o quantità: il risultato position integer è coerente con la colonna esistente e con gli indici degli array JSONB. Non si aggiungono indici o vincoli alle tabelle.

Funzione IMMUTABLE, SECURITY INVOKER, proprietario postgres, search_path vuoto; EXECUTE revocato a PUBLIC, anon, authenticated e service_role. La migrazione verifica privilegi effettivi, inclusi quelli ereditati, e ACL PUBLIC; differenze fanno fallire la migrazione, senza correggere ruoli condivisi. Nessun wrapper public o cambiamento agli schemi esposti; USAGE di authenticated per gli helper RLS preservato.

### Test predisposti e limiti

`supabase/tests/009_shift_identity_order_validation.sql`: layout vuoto e giornate vuote, ordine diverso da quello di ID e orari, inversione dell'array e reset della posizione per giornata, date limite e ID legacy opachi, ID distinti per case/spazi, stesso typeId su più turni, riferimenti archiviati, ID mancante/null/non stringa/blank Unicode, duplicati dentro una giornata e fra giornate, campi alternativi anche concordanti o null, catalogo ambiguo e riferimenti mancanti attraverso la 007, date malformate attraverso la 008. Verifica input e proprietà extra invariati, isolamento delle chiamate, privilegio effettivo e chiamate negate ai tre ruoli API, rollback della scrittura sintetica del chiamante e assenza di nuove ricevute.

Registrato in `supabase/tests/run.sql`; il runner PGlite già presente scopre automaticamente 009 e ne consente l'esecuzione mirata, applicando le migrazioni in memoria. Runner Data API e app invariati. Nessun test eseguito dall'assistente: nuovi esiti e conteggi da confermare dall'utente. PGlite non prova configurazione reale PostgREST/JWT e il blocco non dimostra i futuri conflitti di salvataggio.

Restano separati sovrapposizioni, confronto del vecchio snapshot e delle versioni, gestione completa delle proprietà extra e RPC pubblica atomica con permessi/revisione/ricevuta. La validazione 009 è indipendente dagli intervalli: una voce può avere un layout valido ma un orario non valido; viceversa la 008 da sola non richiede ID o risolve typeId. Il futuro percorso dovrà comporre esplicitamente tutti i contratti senza trattare una sola proiezione come approvazione completa dei dati.

Comandi in `supabase/README.md`, sezione «Identità e ordine privati». Dry-run atteso: solo 20261222000900_shift_identity_order_validation.sql su turni-dev / duksuhxqrdbzqojnbjku, dato l'allineamento 001–008 riferito. Nessuna operazione remota eseguita; fermarsi per la verifica dell'utente.

## 32. Validatori server privati — sovrapposizioni, verifiche pendenti

### Stato e perimetro

Branch verificato `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d`. Le modifiche locali dei precedenti interventi sono preservate. Nessuna modifica alle migrazioni applicate 001–009 o alle RPC esistenti. L'utente riferisce **800 controlli SQL locali, 1074 test applicativi e 357 controlli Data API reali superati**, fixture rimosse e 001–009 allineate su turni-dev: il §31 passa da verifica pendente a collaudo positivo riferito dall'utente. Non sono nuove esecuzioni dell'assistente o prove ulteriori non confermate.

Implementato soltanto il blocco privato di sovrapposizione in `20261222001000_shift_overlap_validation.sql`. Non implementati confronto del vecchio snapshot, versioni delle tipologie, determinazione delle modifiche, RPC pubblica di salvataggio o collegamenti all'app. UI, IndexedDB, recupero e cache invariati. Nessun test, build, controllo sintattico o comando remoto eseguito; nessun account/fixture remoto, email, commit o push.

### Confronto col JavaScript e differenze rilevate prima di intervenire

Fonti esaminate: `src/services/shift-utils.js`, getShiftInterval, intervalsOverlap e findShiftConflicts; `src/components/manual.js`, completeManual (ciclo sulle voci della bozza); `src/components/edit-config.js`, applicazione del candidato ed excludeId. Nessuna di queste funzioni è modificata.

| Aspetto | Comportamento locale effettivo | Contratto privato server |
| --- | --- | --- |
| Predicato | startA < endB e startB < endA. | Operatore && su tsrange [) prodotti dal validatore 008: stessi estremi inclusi/esclusi e stessa relazione per intervalli validi. |
| Estremi adiacenti | Fine di una voce uguale all'inizio dell'altra non confligge. | Nessun epsilon o tolleranza aggiunta, nemmeno a mezzanotte. |
| Notti e più giornate | getShiftInterval determina il termine, anche implicito, poi findShiftConflicts visita tutte le date. | Nessun filtro limitato alla stessa chiave giorno: si confrontano gli intervalli completi, anche oltre mese/anno/bisestile. |
| Giornata intera | [mezzanotte, mezzanotte successiva), confligge con qualsiasi porzione interna anche di una notte iniziata prima. | Stessa durata civile all-day della 008; giornate adiacenti restano disgiunte. |
| Più voci per giorno | Ogni voce valida è distinta, anche con uguale tipologia o uguali orari. | I typeId ripetuti sono consentiti; intervalli uguali con ID diversi confliggono. Non si deduplicano voci o orari. |
| Se stesso | excludeId esclude l'identità in Modifica o il candidato già presente nella mappa combinata dell'Inserimento. | ID univoci garantiti dalla 009; ciascun candidato è confrontato con ID diversi esatti, non con se stesso. ID duplicati sono rifiutati prima, non nascosti dall'esclusione. |
| Storico | Solo il candidato viene confrontato; una coppia storica in conflitto non coinvolta dal candidato resta intatta. Inserimento controlla ogni voce della bozza contro l'intera mappa combinata. | Array esplicito di candidati; si rifiuta ogni coppia in conflitto che ne coinvolga almeno uno. Passare tutti gli ID equivale al controllo di ogni voce; non si impone automaticamente la pulizia delle coppie storiche estranee ai candidati. |
| Voci malformate già esistenti | Il candidato non valido è respinto; giornate non array, kind ignoto e intervalli esistenti invalidi possono essere ignorati nel ciclo di findShiftConflicts. | Differenza reale già introdotta dai contratti cloud 007–009: l'intero snapshot deve superare struttura, riferimenti, identità e intervalli. Anche con zero candidati, una voce malformata è rifiutata. Non si indeboliscono i validatori per imitare la tolleranza del caricamento locale. |
| Confini cloud | JS ammette anno 0000 e letture all-day che ignorano attributi orari; il cloud ha confini più rigorosi già fissati. | Rimangono le decisioni della 008: anno 0000 escluso e attributi non nulli all-day rifiutati. Nessuna nuova differenza temporale introdotta qui. |

Un semplice divieto globale di tutte le sovrapposizioni sarebbe una differenza **non equivalente** al contratto locale delle modifiche: per questo non è stato usato come unica modalità. Non è stato necessario correggere JS o i validatori già applicati; la distinzione è espressa nel contratto del nuovo helper privato, prima di qualsiasi uso applicativo.

### Contratto del solo blocco di sovrapposizione

`turni_private.validate_snapshot_overlaps(p_shift_types jsonb, p_shifts jsonb, p_candidate_ids jsonb) -> void` riceve catalogo completo proposto, mappa completa proposta e array obbligatorio di ID dei candidati già presenti nella mappa. La mappa rappresenta lo stato dopo l'applicazione del candidato: la vecchia voce con lo stesso ID non deve essere duplicata, come nel controllo locale con excludeId. Gli ID sono stringhe non blank, distinti ed esatti (niente trim, cambio case o estrazione della data).

Chiama `validated_snapshot_shift_layout` della 009, che riusa la 007, e `validate_snapshot_intervals` della 008. Ciò avviene anche per lista vuota, prima di qualsiasi confronto. Verifica che ogni candidato esista nel layout proposto; poi confronta gli intervalli prodotti da validated_shift_interval in una CTE materializzata. Nessuna tabella applicativa viene letta o scritta e l'input non è modificato. La materializzazione evita ricalcoli per ogni coppia nel confronto, senza creare cache persistenti o strutture globali.

Tre modalità esplicite attraverso lo stesso parametro, senza default o significati speciali di null:

- Tutti gli ID: controllo completo delle coppie dello snapshot, adatto quando l'intero contenuto deve essere privo di conflitti.
- Sottoinsieme: ciascuna voce scelta contro tutte le altre, comprese altre voci scelte. Coppie storiche fra due voci non scelte non sono oggetto del predicato.
- Array vuoto: nessuna nuova/modificata voce da controllare, ma restano obbligatorie le validazioni cloud 007–009. Non significa snapshot vuoto o autorizzazione a scrivere.

Il sottoinsieme non è un'opzione di sicurezza affidata al client. La futura RPC privilegiata dovrà **derivare e verificare sul server** le voci rilevanti dal contratto dell'operazione e/o dal confronto dei turni precedenti: non potrà accettare una lista arbitraria del client che ometta i conflitti. Questa determinazione e il confronto delle versioni delle tipologie non sono implementati qui. Nessun endpoint pubblico consente oggi di sfruttare il parametro per salvare dati.

Errori statici SQLSTATE 22023: invalid-overlap-candidates per collezione non array o null; invalid-overlap-candidate-id per elemento non stringa/blank; duplicate-overlap-candidate; unknown-overlap-candidate; shift-overlap per un conflitto. Nessun nome, ID o contenuto viene incluso nel messaggio. Gli errori dei blocchi 007–009 rimangono tali. Nessuna nuova soglia su durata, dimensioni, quantità o tolleranze di contatto.

Funzione IMMUTABLE, SECURITY INVOKER, proprietario postgres, search_path vuoto; EXECUTE revocato a PUBLIC, anon, authenticated e service_role e verificato anche per privilegi ereditati. Nessun wrapper public, modifica RLS o cambiamento agli schemi esposti. Nessuna gestione di permessi/revisione/ricevute o attivazione di scritture.

### Test predisposti e limiti

`supabase/tests/010_shift_overlap_validation.sql` copre voci disgiunte e adiacenti, sovrapposizione parziale di un minuto, contenimento, identici intervalli con ID diversi, notti contro giorni precedenti/successivi, confini di mese/anno/bisestile, giornate intere adiacenti e in conflitto, mezzanotte, esclusione di sé, storico estraneo preservato e rilevato passando tutti gli ID. Copre candidati malformati/duplicati/assenti, riferimenti mancanti, intervalli invalidi e ID duplicati tramite 007–009 anche con lista vuota; input, ordine, extra e endDate esplicito/omesso invariati; privilegi effettivi/chiamate negate, rollback del chiamante e assenza di nuove ricevute.

Registrato in `supabase/tests/run.sql`; il runner PGlite scopre automaticamente 010 e consente selezione mirata. Runner Data API e applicazione invariati. Nessun test eseguito dall'assistente; i risultati nuovi sono da confermare dall'utente. Il confronto SQL è su dati sintetici, non dimostra prestazioni o concorrenza di un futuro salvataggio. La verifica può comportare confronto di molte coppie; prima del rilascio andranno misurati costi e limiti dello snapshot già previsti nel piano, senza imporre soglie arbitrarie ora. PGlite non verifica la configurazione reale PostgREST/JWT.

Restano separati confronto dei turni vecchi/nuovi per la selezione affidabile dei candidati, regole delle versioni delle tipologie, mapping completo degli extra e RPC pubblica atomica con autorizzazione/revisione/ricevuta. Non dichiarare pronto il salvataggio cloud sulla sola base di questi helper.

Comandi in `supabase/README.md`, sezione «Sovrapposizioni private». Dry-run atteso: solo 20261222001000_shift_overlap_validation.sql su turni-dev / duksuhxqrdbzqojnbjku, dato l'allineamento 001–009 riferito. Nessuna operazione remota eseguita; fermarsi per la verifica dell'utente.

## 33. Validatori server privati — confronto delle tipologie, verifiche pendenti

### Stato e perimetro

Branch verificato `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d`. Le modifiche locali dei precedenti interventi sono preservate. Nessuna modifica alle migrazioni applicate 001–010 o alle RPC esistenti. L'utente riferisce **849 controlli SQL locali, 1074 test applicativi e 357 controlli Data API reali superati**, fixture rimosse e 001–010 allineate su turni-dev: il §32 passa da verifica pendente a collaudo positivo riferito dall'utente. Non sono nuove esecuzioni dell'assistente né conferme di prove ulteriori non riportate.

Implementato soltanto il blocco privato di transizione delle tipologie in `20261222001100_type_transition_validation.sql`. Nessuna RPC di salvataggio, confronto dei candidati per le sovrapposizioni, migrazione di dati storici o collegamento all'app. UI, IndexedDB, recupero e cache invariati. Nessun test, build, controllo sintattico o operazione remota eseguito; nessun account/fixture remoto, email, commit o push.

### Regole locali ricostruite e differenze rilevate prima della scelta

Fonti esaminate: `src/components/edit-config.js`, isUsed, resolveEditableType, getUnusedActiveType, archiveType, reactivateType e handler saveType, oltre ai rami di riproposizione degli intenti; `manual.js`, completamento con soli tipi attivi; `type-utils.js`, confronto delle sigle e predicati dei record. Schema confrontato: shift_types, indice shift_types_active_code e FK shifts(calendar_id,type_id) nella migrazione 001.

| Aspetto | Regola locale effettiva | Vincolo SQL già applicato e comportamento del blocco |
| --- | --- | --- |
| Uso storico | isUsed cerca typeId nei turni presenti. Non esiste un contatore di uso permanente o un flag ever-used. | Nessun dato di utilizzo permanente nello schema. Il blocco protegge ogni tipologia referenziata nel vecchio snapshot: non può essere riscritta/eliminata nello stesso passaggio, neppure togliendone tutti i turni nella proposta. Non inventa un passato ulteriore non ricostruibile dagli input. |
| Modifica usata | saveType confronta esattamente code/description/color; se usata archivia l'ID precedente e aggiunge un nuovo ID, senza toccare i riferimenti dei turni salvati. | La FK da sola impedisce DELETE con riferimenti ma non UPDATE dei campi della tipologia. Il blocco aggiunge immutabilità esatta di code/description/color e conservazione dell'ID vecchio referenziato, anche per versioni già archiviate. Nessun trim, folding del colore o normalizzazione della sigla rende lecita una modifica storica. |
| Modifica inutilizzata | Tipo attivo non usato modificato sullo stesso ID; i valori UI sono preparati dal form. | Consentita se non referenziato nel vecchio snapshot e non archiviato. Se viene usato per la prima volta nel nuovo, la nuova definizione non sovrascrive una relazione storica: è consentita. I riferimenti nuovi devono comunque risolvere sul catalogo nuovo. |
| Eliminazione | getUnusedActiveType consente solo tipi attivi univoci e senza riferimenti attuali. Le archiviate non hanno azione Elimina. | FK non basta quando si eliminano insieme tutti i turni o si ricollegano a un clone. Il blocco rifiuta rimozione di ogni ID usato nel vecchio e di ogni tipo già archiviato, anche se non più referenziato. Una attiva non usata può sparire solo se nessun riferimento nuovo la richiede, già controllato da 007. |
| Archiviata | resolveEditableType non permette modifica. Si può riattivare; solo dopo si torna al percorso di modifica o eliminazione. | Il solo archived boolean SQL non protegge i contenuti. Il blocco consente il cambio del flag, non modifica dei campi durante la riattivazione nello stesso passaggio. Per modificare/eliminare un'archiviata inutilizzata occorre prima un salvataggio di riattivazione, poi un nuovo passaggio nel quale risulti attiva. |
| Riuso sigle | Unicità solo fra attive con trim/toLowerCase. Archiviare libera la sigla; la riattivazione controlla collisioni. | Riutilizzato il blocco 007 con lower/collation già applicati: archiviate possono condividere sigla, nuove attive possono riutilizzarla solo se non collide con un'altra attiva. Non introdotta una riserva perpetua delle sigle. |
| Riferimenti archiviati | Inserimento usa soli tipi attivi; Modifica consente il tipo archiviato solo se è già quello della voce corrente (isUnchangedArchivedType). | La FK accetta ogni tipo esistente, anche archiviato. Il blocco permette nel nuovo snapshot riferimenti archiviati solo se la stessa coppia esatta ID turno/typeId esisteva nel vecchio; consente cambi di orario mantenendo la relazione. Nuovi turni e riassegnazioni ad archiviate sono rifiutati. Riattivare il tipo lo rende utilizzabile. |
| Parentela delle versioni | Il controller conosce l'intento version e conserva beforeType in memoria. I record non hanno parent_id/version_of. | Il blocco non può inferire quale nuovo ID sia discendente di quale vecchio. Valida conservazione del vecchio, flag e catalogo/riferimenti nuovi; non associa versioni per somiglianza di sigla/descrizione e non richiede archiviazione per ogni creazione indipendente. |

Le differenze SQL/locale sono documentate prima di cambiare il comportamento server: FK e indice non esprimono le regole del controller. Sono introdotti soltanto controlli privati di transizione, non una riscrittura dello storico, un flag ever-used o un nuovo legame di parentela. La UI e lo schema dei dati restano invariati.

### Contratto implementato

`turni_private.validate_snapshot_type_transition(p_old_types jsonb, p_old_shifts jsonb, p_new_types jsonb, p_new_shifts jsonb) -> void` riceve cataloghi e mappe complete. Il vecchio snapshot dovrà essere quello letto dal server sotto lock e revisione, **mai una dichiarazione non verificata del client**. Questa funzione pura non garantisce da sola provenienza, permessi, revisione o atomicità della futura scrittura.

Riusa validated_snapshot_shift_layout della 009 (e quindi 007) e validate_snapshot_intervals della 008 su entrambi gli snapshot. Input legacy o ambigui vengono rifiutati secondo i contratti cloud già approvati, non riparati. Per ciascun ID vecchio si controllano riferimenti vecchi, presenza nel nuovo catalogo e campi esatti; poi si controllano tutte le relazioni nuove a tipi archiviati. Non si verifica il colore solo visivamente: anche cambiare il case della stringa storica è una modifica, coerentemente con il confronto esatto del controller. Il flag archived può cambiare senza riscrivere il contenuto; omissione e false mantengono il significato attivo della 007, senza aggiungere proprietà al JSON.

Conseguenze esplicite:

- Archiviare una versione usata e aggiungerne una nuova attiva con ID diverso è valido; la vecchia definizione e i riferimenti storici restano. Se la sigla viene riutilizzata mentre la precedente rimane attiva, 007 rifiuta la collisione.
- Rimuovere i turni vecchi e insieme cancellare o riscrivere la tipologia che usavano è rifiutato. Un ID nuovo sostitutivo e il relink dei turni non mascherano l'eliminazione della versione vecchia.
- Una tipologia attiva senza riferimenti vecchi può essere modificata sul posto, anche prima della prima assegnazione nel nuovo snapshot. Non si equipara il primo utilizzo a un riferimento storico già esistente. Riferimenti nuovi a tipi eliminati sono sempre rifiutati da 007.
- Tipo già archiviato: campi protetti anche senza riferimenti. Una riattivazione senza collisioni conserva i campi; se poi risulta attivo e inutilizzato nel successivo snapshot, può essere modificato o eliminato secondo isUsed. Non si presume un utilizzo permanente dopo la scomparsa di ogni riferimento in transazioni precedenti.
- La relazione storica a un'archiviata è definita da ID turno e typeId, non dalla sola presenza del typeId altrove. Un nuovo ID turno, un nuovo collegamento o una nuova assegnazione mentre il tipo viene archiviato nello stesso passaggio non sono una conservazione della relazione.

Il controllo non ricostruisce l'intera sequenza di comandi UI da uno stato finale: senza un contratto di intenti o parentela non distingue una creazione indipendente da una nuova versione con altro codice. La futura RPC dovrà definire l'eventuale requisito di traccia degli intenti, se necessario, senza inventare correlazioni o modificare dati passati. Le proprietà extra restano intatte; il loro mapping persistente completo rimane una decisione separata già aperta. Nessuna nuova soglia su lunghezze o quantità.

Errori statici SQLSTATE 22023: used-type-removed, used-type-content-changed, archived-type-removed, archived-type-content-changed, archived-type-new-reference. Errori strutturali, duplicati e riferimenti rimangono i codici dei blocchi 007–009. Nessun contenuto dello snapshot è incluso nei messaggi. Non viene invocato 010 con tutti gli ID: ciò imporrebbe una pulizia delle sovrapposizioni storiche estranea all'incarico; il futuro salvataggio dovrà comporre anche il controllo dei candidati pertinente.

Funzione IMMUTABLE, SECURITY INVOKER, proprietario postgres, search_path vuoto; EXECUTE revocato a PUBLIC, anon, authenticated e service_role e verificato anche per privilegi ereditati. Nessun wrapper public, modifica RLS, tabella o schema esposto aggiunto. Nessuna lettura/scrittura delle tabelle applicative, ricevuta o migrazione dei dati.

### Test predisposti e limiti

`supabase/tests/011_type_transition_validation.sql` copre invarianti delle versioni usate, modifiche esatte di sigla/descrizione/colore, ID sostitutivo e relink rifiutati, archiviazione più nuova versione, riuso sigla, inutilizzata modificata/eliminata/primo utilizzo, riferimenti vecchi e nuovi, archiviata utilizzata e inutilizzata, riattivazione lecita e collisioni, stesso riferimento archiviato con orari modificati, nuove assegnazioni ad archiviate rifiutate, cataloghi ambigui/null, input invariato, privilegi effettivi/chiamate negate e rollback del chiamante con nessuna nuova ricevuta.

Registrato in `supabase/tests/run.sql`; il runner PGlite scopre automaticamente 011 e ne consente l'esecuzione mirata, applicando le migrazioni in memoria. Runner Data API e app invariati. Nessun test eseguito dall'assistente: nuovi conteggi e compatibilità da confermare dall'utente. Non sono provati JWT/PostgREST, concorrenza, provenienza del vecchio snapshot sotto lock o persistenza di versioni tramite una RPC che ancora non esiste.

Restano separati derivazione affidabile dei candidati per le sovrapposizioni, mapping completo degli snapshot/extra, eventuale contratto di intenti, RPC atomica con autorizzazione/revisione/ricevuta e adattatore. Non dichiarare abilitate o complete le scritture cloud sulla sola base degli helper.

Comandi in `supabase/README.md`, sezione «Transizioni delle tipologie private». Dry-run atteso: solo 20261222001100_type_transition_validation.sql su turni-dev / duksuhxqrdbzqojnbjku, dato l'allineamento 001–010 riferito. Nessuna operazione remota eseguita; fermarsi per la verifica dell'utente.

## 34. Validatori server privati — confronto dei turni e candidati derivati, verifiche pendenti

### Stato e perimetro

Branch verificato `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d`. Le modifiche locali dei precedenti interventi sono preservate. Nessuna modifica alle migrazioni precedenti o alle RPC esistenti. L'utente riferisce 011 applicata su turni-dev, **1074 test applicativi, 905 controlli SQL locali e 358 controlli Data API superati**, fixture remote rimosse: il §33 passa da verifica pendente a collaudo positivo riferito dall'utente. Non sono nuove esecuzioni dell'assistente o prove ulteriori non riportate.

Implementato soltanto il blocco privato di transizione dei turni in `20261222001200_shift_transition_validation.sql`. Non esistono ancora RPC pubblica di salvataggio, lettura dello stato sotto lock, scritture cloud o collegamenti applicativi. UI, IndexedDB, recupero e cache invariati. Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito. Nessun account/fixture remoto, email, commit o push.

### Regole locali esaminate e decisioni sui candidati

Fonti: `src/components/manual.js`, completeManual (ID nuovi della bozza, controllo di ciascuna voce nella mappa combinata e append); `src/components/edit-config.js`, applicazione del candidato (stesso ID, typeId proposto, orari/endDate derivati e chiamata a findShiftConflicts con excludeId); `src/services/shift-utils.js`, intervalli semiaperti e confronto del candidato con tutte le altre voci. I blocchi privati 007–011 sono riutilizzati, non modificati.

| Differenza fra vecchio e nuovo | Candidato alla 010 | Motivazione e comportamento |
| --- | --- | --- |
| Nuovo ID | Sì | Inserimento è una nuova voce contro tutto lo snapshot proposto, incluse altre aggiunte. Un ID sostitutivo non può ereditare l'esenzione di uno storico invariato. |
| ID eliminato | No | Non esiste più un intervallo da controllare. La rimozione può risolvere un conflitto, non deve crearne uno per le voci rimaste invariate. Restano i vincoli di conservazione delle tipologie della 011. |
| Stesso ID, data diversa | Sì | Associazione alla giornata cambiata, non dedotta dalla stringa ID. Le date sono già canoniche e valide secondo 008/009. |
| Stesso ID, typeId diverso | Sì | Il controller Modifica chiama findShiftConflicts anche per una riassegnazione della tipologia: il turno diventa rilevante anche se orari identici. |
| Stesso ID, kind o intervallo diverso | Sì | Cambiamento temporale: il candidato deve essere disgiunto da ogni altra voce proposta. Modalità esplicitamente confrontata oltre al range [). |
| Stesso ID, sola posizione diversa | No, ma differenza rilevata | Position esprime ordine di presentazione, non intervallo. Inserimenti/rimozioni possono spostare gli indici senza modificare i turni. Promuoverli automaticamente a candidati farebbe fallire rimozioni/aggiunte lecite per conflitti storici non coinvolti. Anche un riordino puro non cambia il predicato temporale. |
| EndDate omesso/esplicito con identico range | No | La 008 produce lo stesso intervallo. Non si introduce un conflitto soltanto per una differenza rappresentativa dello snapshot letto/costruito; il JSON originale resta invariato. |
| Solo metadati extra o stato delle tipologie | No | Nessun cambiamento dell'identità, della relazione typeId o del tempo del turno. I tipi sono comunque verificati dalla 011; gli extra non vengono riscritti o scartati da questo helper. Il mapping persistente resta separato. |
| Tutti i campi significativi invariati | No | La coppia storica in conflitto non è candidata solo perché il calendario viene salvato per altri motivi. |

Il controllo della posizione confronta l'indice dell'array solo per ID rimasti nello stesso giorno; registra ogni cambiamento, compresa la compattazione. Non tenta di indovinare se un utente abbia riordinato manualmente o se l'indice sia cambiato per rimozione. Un movimento di data è già una modifica candidata, indipendentemente dal nuovo indice.

Differenza di osservabilità dal controller: il click su Salva in Modifica può chiamare findShiftConflicts anche riproponendo gli stessi valori. Due snapshot identici non contengono l'intento del click; questo blocco definisce un **confronto semantico dello stato**, non ricostruisce comandi UI invisibili negli input. Non inventa un candidato o un intento in quel caso e non modifica il comportamento locale. Un eventuale requisito futuro di convalida per un comando senza differenze richiederebbe un contratto di operazione esplicito, non una lista di omissioni scelta dal client.

### Contratto implementato

`turni_private.validate_snapshot_shift_transition(p_old_types jsonb, p_old_shifts jsonb, p_new_types jsonb, p_new_shifts jsonb) -> jsonb` non ha alcun parametro candidateIds. La futura RPC dovrà leggere il vecchio snapshot dal database sotto lock/revisione, non accettarlo come verità dal client. Solo allora la derivazione sarà affidabile nel percorso di scrittura: questa funzione privata pura non verifica provenienza, accesso o revisione da sola.

1. Invoca validate_snapshot_type_transition della 011, che valida entrambi gli snapshot tramite 009/007 e 008 e protegge le definizioni storiche, gli archiviati e i riferimenti. Nessuna normalizzazione o riparazione di dati vecchi/nuovi.
2. Costruisce rappresentazioni temporanee in CTE materializzate con ID esatto, chiave giorno, indice dell'array, typeId, kind e range civile prodotto dalla 008. Niente cache persistente, ordinamento automatico delle voci o conversioni di fuso.
3. Confronta per ID con full join esatto C: aggiunti, rimossi, modificati semanticamente e indici cambiati vengono distinti. Un ID nuovo è aggiunta, non sinonimo di un ID rimosso; niente correlazioni euristiche per orario o tipo.
4. Deriva candidateIds come unione di aggiunti e modificati semanticamente, senza duplicati, nell'ordine giorno/array del nuovo snapshot. Rimossi sono ordinati secondo lo stato vecchio. OrderChangedIds è distinto dai candidati e segue lo stato nuovo.
5. Chiama la 010 sul catalogo/mappa nuovi con la sola lista derivata. La 010 confronta i candidati con tutte le altre voci nuove, incluse quelle invariate; non considera una vecchia voce rimossa come conflitto e non esegue una pulizia globale dello storico estraneo.

Risultato interno esatto: `{candidateIds:[], addedIds:[], modifiedIds:[], removedIds:[], orderChangedIds:[]}` con gli ID pertinenti. modifiedIds riguarda i soli ID presenti in entrambi con data/typeId/kind/range diversi; non comprende ordine puro o extra. Gli array vuoti sono espliciti. La funzione restituisce il risultato solo dopo i controlli riusciti; un errore 007–011 o shift-overlap impedisce il ritorno di un esito accettato. Non aggiunge codici d'errore nuovi.

Questo delta è una struttura **privata di lavoro**, non il contratto di una ricevuta pubblica né un catalogo da esporre dopo la revoca. Non deve essere copiato automaticamente nel futuro risultato minimo/operation_receipts. Nessun dato viene scritto, nessuna revisione incrementata e nessun snapshot modificato.

Esempi di storico: due voci a=08:00–14:00 e b=12:00–16:00 rimangono ammesse se invariate; aggiungere una voce 17:00–18:00 disgiunta non le rende candidate. Cambiare il typeId di a o ridurne la fine a 13:00 la rende candidata e la 010 rifiuta il conflitto con b. Portare la fine di a a 12:00 è ammesso perché gli estremi si toccano. Rimuovere una voce estranea che precedeva a/b nell'array cambia solo le loro posizioni, non il loro stato temporale. Rinominare l'ID di a viene trattato come rimozione più aggiunta e non maschera il conflitto.

Funzione IMMUTABLE, SECURITY INVOKER, proprietario postgres, search_path vuoto; EXECUTE revocato a PUBLIC, anon, authenticated e service_role e verificato anche per privilegi ereditati. Nessun wrapper public, modifica RLS, tabella o schema esposto aggiunto. Migrazioni 001–011 invariate.

### Test predisposti e limiti

`supabase/tests/012_shift_transition_validation.sql`: snapshot vuoti, storico invariato, aggiunte disgiunte/adiacenti/in conflitto, due aggiunte in conflitto, notti fra anni, equivalenza endDate implicito/esplicito, rimozioni anche totali, compattazione degli indici, riordino, spostamento di data, riassegnazione di tipo, modifica intervallo/modalità, cambio ID come aggiunta/rimozione e tentativo di mascherare lo storico. Verifica risultato del delta, metadata-only delle tipologie, extra, riuso effettivo delle validazioni 007–011, input invariato, privilegi effettivi/chiamate negate e rollback del chiamante senza nuove ricevute.

Registrato in `supabase/tests/run.sql`; il runner PGlite scopre automaticamente 012 e ne consente l'esecuzione mirata, applicando le migrazioni in memoria. Runner Data API e app invariati. Nessun test eseguito dall'assistente; nuovi risultati da confermare dall'utente. Non sono provati JWT/PostgREST, concorrenza, costi su grandi snapshot o acquisizione effettiva del vecchio stato sotto lock da parte di una RPC non ancora esistente.

Restano separati RPC atomica con autorizzazione/revisione/ricevuta, mapping completo dei campi/extra, limiti misurati prima del rilascio, eventuali intenti non ricostruibili dagli snapshot e adattatore di scrittura. Non dichiarare abilitate scritture cloud sulla sola base del blocco privato.

Comandi locali in `supabase/README.md`, sezione «Confronto privato dei turni». Come richiesto, prima verifiche locali dell'utente e poi valutazione del dry-run remoto. Quando autorizzato, attesi solo 20261222001200_shift_transition_validation.sql e target turni-dev / duksuhxqrdbzqojnbjku, dato lo stato della 011 riferito. Nessuna operazione remota eseguita; fermarsi per la verifica dell'utente.

## 35. Preparazione privata del tentativo di salvataggio — verifiche pendenti

### Stato, letture preliminari e confine del microintervento

Branch verificato `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d`. Le modifiche locali preesistenti sono preservate. Prima delle modifiche riesaminati AGENTS.md, piano cloud, README e migrazioni 006–012, con riferimento al protocollo del §6, alla rinomina 006 e ai blocchi privati 007–012. La 012 è riferita applicata/allineata su turni-dev: **1074 test applicativi, 944 controlli SQL locali e 357 controlli Data API superati**, cleanupComplete:true. Il §34 passa da verifica pendente a collaudo positivo riferito dall'utente; nessuna nuova esecuzione dell'assistente o conferma di prove ulteriori non riportate.

La sola nuova migrazione 20261222001300_snapshot_save_attempt.sql prepara l'involucro privato di revisione/idempotenza del futuro salvataggio e il formato minimo delle sue ricevute. Non implementa la scrittura dello snapshot, aggiornamento revisione, INSERT di una ricevuta o RPC pubblica. Il passo successivo dovrà implementare mapping/scrittura e registrazione atomica della ricevuta nello stesso contesto transazionale, su incarico distinto. App e adattatore cloud rimangono in sola lettura; IndexedDB, recupero, cache e migrazioni applicate invariati.

### Contratto scelto

`turni_private.prepare_calendar_snapshot_save(p_operation_id uuid, p_calendar_id uuid, p_expected_revision bigint, p_shift_types jsonb, p_shifts jsonb) -> jsonb`, VOLATILE e SECURITY INVOKER, proprietario postgres, search_path vuoto e DateStyle ISO/MDY locale alla funzione. EXECUTE negato a PUBLIC, anon, authenticated e service_role e verificato anche per privilegi ereditati. Nessun wrapper public. La configurazione DateStyle non è globale: rende canoniche le chiavi data lette dalla funzione SQL dello snapshot prima di invocare i validatori, poi viene ripristinata dal motore.

La futura RPC privilegiata dovrà invocare questo helper come postgres con claim Auth ordinarie intatte. L'autore deriva da auth.uid() e dalla claim role authenticated, non da parametri client. Per un tentativo nuovo serve essere proprietario o editor attuale di un calendario attivo; viewer, estraneo, anonimo e calendario assente/tombstone ricevono diniego. Il ruolo admin non costituisce una prova di autorizzazione dell'utente: i test locali di queste regole usano claim controllate nel motore scratch, mentre quelli Data API controllano con JWT reali soltanto i percorsi effettivamente esposti oggi.

Sequenza del tentativo:

1. Validazione parametri essenziali, revisione 0..9007199254740991, JSON non SQL NULL; nessuna normalizzazione. Il payload dettagliato viene validato dai blocchi dopo il lock per un tentativo nuovo.
2. SHA-256 calcolato sul server dal JSONB con versione contratto 1, kind save-calendar, calendario, revisione attesa, array shiftTypes e mappa shifts. Chiave primaria della ricevuta autore/operation_id. Nessuna impronta fornita dal client.
3. Advisory lock transazionale sul medesimo namespace `turni.operation:autore:ID` già usato dalla 006, per serializzare anche il riuso dell'ID fra tipi diversi. Le collisioni dell'hash del lock aggiungono soltanto attesa; il confronto della ricevuta resta esatto.
4. Ricerca della ricevuta dello stesso autore/ID prima delle verifiche sullo stato corrente. Tipo, calendario e impronta devono coincidere; altrimenti PT409 / operation-id-reused. Una ricevuta valida produce soltanto `{status:"replayed", result:{ok:true,revision}}`, senza snapshot, delta, hash o informazioni correnti, anche dopo revoca o eliminazione logica.
5. In assenza di ricevuta: lock FOR UPDATE sulla riga calendario, controllo esistenza/tombstone, ruolo owner/editor attuale e revisione attesa. Revisione obsoleta produce PT409 / calendar-revision-conflict. Mancanza di accesso non espone quale condizione sia fallita: 42501 / calendar-unavailable.
6. Verifica del tetto revisione, lettura dello snapshot corrente tramite read_calendar_snapshot **sul server dopo il lock**, controllo coerenza della revisione e invocazione della 012 col vecchio contenuto letto, mai passato dal client. La 012 compone 011, 010 e 007–009, incluse protezioni delle versioni e candidati derivati. Una incoerenza inattesa dello snapshot produce 40001 / calendar-snapshot-inconsistent, senza ritentativo interno.
7. Restituzione del solo contesto privato prepared: operationId, calendarId, baseRevision, nextRevision, payloadHash esadecimale e delta della 012. È materiale interno per il futuro writer, non una ricevuta pubblica o un commit. Non deve essere trasmesso come esito di successo o persistito automaticamente in operation_receipts.

Il lock dell'operazione precede il lock calendario. Non viene preso il lock catalogo del proprietario: il salvataggio non cambia nome/origine/catalogo; la 006 lo prende perché rinomina. Tutti i futuri writer di dati/membri/tombstone dovranno rispettare lo stesso lock calendario, così revoca e salvataggio sono ordinati. L'helper non garantisce coerenza contro manutenzione amministrativa fuori da quel protocollo.

### Revisione, retry e ricevute

Il salvataggio futuro avrà revisione attesa obbligatoria e incremento singolo anche se il contenuto è identico: è il comportamento di `storage.js/saveCalendarState`, distinto dal no-op della rinomina 006. Un retry già registrato non è un nuovo salvataggio e non incrementa. Al limite massimo, preparare un tentativo nuovo fallisce con 22003 / calendar-revision-exhausted anche a dati identici. Nessun incremento viene materialmente eseguito dalla 013.

Il nuovo CHECK save_receipt_minimal richiede per save-calendar calendario non nullo e risultato con esattamente `{ok:true,revision}`; revisione numerica intera 1..9007199254740991. Nessun nome, snapshot, delta o hash nel risultato. Le altre operazioni non cambiano. Le ricevute save-calendar preesistenti incompatibili fanno fallire la migrazione, senza riscrittura o pulizia automatica. La fixture del vecchio test 002_constraints è aggiornata con revision:1, conservando il medesimo test del vincolo che impedisce la pulizia fisica del calendario.

- Stesso autore/ID/payload dopo ricevuta: esito storico prima del controllo revisione/ACL corrente. Non riesegue validator o mutazione sui dati attuali e non espone lo stato corrente.
- Stesso ID con tipo, calendario, revisione o JSON diversi dopo ricevuta: rifiuto. Array order e valori JSON esatti fanno parte dell'impronta; l'ordine delle chiavi oggetto è quello canonico JSONB. EndDate omesso/esplicito può essere semanticamente equivalente per la 012, ma resta un payload diverso per il retry: ritentare il payload originario, non rigenerarlo diversamente. Nessun trim, eliminazione extra o aggiunta di default.
- Risposta persa dopo un futuro commit: riutilizzare ID e payload originari. La ricevuta autorizza solo l'esito storico, anche se la revisione è avanzata o il ruolo è stato revocato. L'attuale tabella consente SELECT delle proprie colonne minime via RLS; la RPC read_calendar_operation_receipt della 006 rimane limitata alla rinomina e non è stata estesa implicitamente.
- Nessuna ricevuta: può significare assenza di commit, richiesta ancora pendente o rollback, non prova da sola fallimento. Prepared non è una prenotazione durevole dell'ID. Due chiamate di sola preparazione senza ricevuta non dimostrano un successo e possono entrambe prepararsi, in sequenza.
- Retry dopo revisione obsoleta: conservare la bozza, rileggere/revisionare esplicitamente e creare un nuovo tentativo per un payload/base diversi; non trasformare un conflitto in retry automatico con dati modificati.

La futura RPC deve eseguire preparazione, tutte le scritture, incremento della revisione e INSERT della ricevuta **nella stessa transazione**. Non può chiamare preparazione in una richiesta e scrittura in una seconda: i lock durano fino alla fine della transazione chiamante e poi si rilasciano. Non deve creare una ricevuta prima di aver completato le scritture, né trattare prepared come risultato confermato. Nessuna pulizia fisica, TTL o politica di scadenza introdotta per ricevute/tombstone.

### Test predisposti e limiti dichiarati

`supabase/tests/013_snapshot_save_attempt.sql`: proprietario/editor e dinieghi di ruoli, revisione corrente/obsoleta/esaurita, calendario assente/tombstone, DateStyle, lettura dello stato vecchio dal server attraverso il controllo delle versioni, lock mantenuti nella transazione, preparazione senza mutazione/ricevuta, namespace fra autori/tipi, impronta di payload/target/revisione, replay dopo perdita simulata della risposta e revoca, minimizzazione della ricevuta e rollback congiunto. Un helper pg_temp **simula** un commit a contenuto invariato aggiornando revisione e ricevuta: non è un writer dello snapshot aggiunto all'app o al database permanente. La perdita della risposta è modellata ignorando il risultato, non interrompendo realmente HTTP; il commit logico è interno al test, le fixture esterne sono poi rollbackate dal runner.

I test SQL con claim impostate non verificano Auth/JWT reale. La verifica in pg_locks mostra lock presenti dopo il ritorno, non dimostra contesa simultanea, attesa di un secondo writer, deadlock o revoca concorrente. Per la futura RPC serviranno test con connessioni indipendenti/barriere e JWT ordinari che esercitino un salvataggio realmente esposto, oltre alla transazione completa e ai guasti di rete.

`supabase/tests/support/save-attempt-api-cases.mjs` aggiunge invece casi **reali Data API da eseguire in seguito** con i JWT ordinari già ottenuti dal runner: wrapper pubblico assente, schema privato escluso, PATCH diretti negati, ricevuta sintetica minima leggibile al solo autore su calendario tombstone, hash non selezionabile e rimozione verificata della fixture. La ricevuta viene inserita via SQL amministrativo solo come fixture e non è presentata come prova di commit. Non si apre un wrapper di test, non si usano privilegi amministrativi per dichiarare riuscite scritture utente.

Runner run-api aggiornato con --save-attempt-only e preflight di 001–013/privilegi effettivi prima di account o fixture. Senza selettore comprende nuovo blocco, rinomina e regressioni esistenti; --rename-only resta selezione della rinomina. La fixture nuova viene rimossa prima dei vecchi test, preservando i loro conteggi attesi; la pulizia generale conserva il controllo dei residui e degli account sintetici. Nessuna chiave/password/JWT in file o output condiviso: credenziali in memoria, errori sanitizzati. Con la sola 012 applicata il runner si fermerà nel preflight, senza creare account.

Nuovo SQL registrato in run.sql e scoperto automaticamente da run-local.mjs. Nessun test eseguito dall'assistente. App/adattatore readonly, recupero, IndexedDB e cache invariati. Nuovi esiti, tempi e compatibilità da confermare dall'utente.

### Ordine delle verifiche e prossimo confine

Comandi locali e quelli Data API differiti in `supabase/README.md`, sezione «Preparazione privata del salvataggio». Prima i risultati locali; solo dopo valutazione del dry-run remoto. Quando autorizzato, attesi solo 20261222001300_snapshot_save_attempt.sql e target turni-dev / duksuhxqrdbzqojnbjku. Non è stato eseguito nessun comando remoto e non si autorizza un push automatico.

Il prossimo blocco resta la scrittura/mappatura atomica dello snapshot e della ricevuta nello stesso contesto, comprese decisioni aperte su extra e limiti misurati; successivamente eventuale RPC pubblica e collaudo JWT di successo/conflitto/retry. Non dichiarare pronto o attivo il salvataggio cloud con questa sola preparazione privata.

## 36. RPC atomica dello snapshot isolata dall'app — verifiche pendenti

### Stato e perimetro

Branch verificato `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d`. Le modifiche locali dei precedenti interventi sono preservate; nessuna modifica alle migrazioni applicate 001–013. Prima di intervenire riesaminati AGENTS.md, piano cloud, README Supabase, schema e migrazioni 006–013. La 013 è riferita applicata/allineata su turni-dev: **1074 test applicativi, 1011 controlli SQL locali e 381 controlli Data API superati**, cleanupComplete:true. Il §35 passa da verifica pendente a collaudo positivo riferito dall'utente, non una nuova esecuzione dell'assistente.

La sola nuova migrazione 20261222001400_calendar_snapshot_save.sql introduce la RPC backend atomica. Non viene collegata al router, all'adattatore cloud o alla UI: l'applicazione resta in sola lettura per il cloud. IndexedDB, recupero e cache invariati. Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito. Nessun account/fixture remoto creato, commit o push.

### Contratto effettivo

`public.save_calendar_snapshot(p_operation_id uuid, p_calendar_id uuid, p_expected_revision bigint, p_shift_types jsonb, p_shifts jsonb) -> jsonb`, risultato esatto `{ok:true, revision}`. SECURITY DEFINER, proprietario postgres, VOLATILE, search_path vuoto e DateStyle ISO/MDY locale alla funzione. EXECUTE concesso soltanto ad authenticated; la 013 verifica l'identità delle claim e il ruolo owner/editor del calendario attivo. Viewer/estraneo/anonimo/service_role non ricevono un percorso di scrittura. Non vengono concessi privilegi diretti su tabelle o colonne: la migrazione verifica anche PUBLIC e privilegi effettivi ereditati, fallendo in caso di anomalie.

1. Invoca prepare_calendar_snapshot_save della 013: advisory lock autore/ID, confronto ricevuta/impronta, lock calendario, autorizzazione, revisione, lettura dello snapshot precedente sul server e validatori 007–012. Il chiamante non può fornire il vecchio stato né candidati da omettere.
2. Se la 013 riconosce un replay, ritorna immediatamente il solo risultato storico. Nessuna scrittura, rilettura corrente o nuova restrizione di mapping del tentativo fresco: replay identico rimane storico anche dopo revoca e successive revisioni.
3. Per un contesto prepared controlla che tutti i campi del payload siano mappabili. Poi applica rimozioni, tipi, turni, revisione/timestamp e ricevuta nella stessa transazione. Nessuna attesa o callback client fra preparazione e commit.
4. Restituisce la ricevuta minima soltanto dopo tutte le scritture. Ogni errore impedisce il successo e annulla anche le scritture precedenti nella chiamata, inclusi flag temporanei, revisione e timestamp.

Hash/retry restano quelli della 013: versione 1, kind save-calendar, calendario, revisione attesa e JSONB esatto di catalogo/mappa. Stesso autore/ID con payload identico ritorna la revisione storica; tipo/calendario/revisione/payload diversi dopo commit producono PT409 / operation-id-reused. Una nuova operazione con revisione obsoleta produce PT409 / calendar-revision-conflict. Mancanza di accesso o calendario assente/tombstone produce 42501 / calendar-unavailable; anonimo non ha EXECUTE. Tetto revisione invariato e nessun retry automatico con payload diverso.

### Mapping esplicito, ordine e prevenzione della perdita di dati

I validatori privati 007–012 ammettono proprietà extra perché non scrivono. Il writer invece non può conservarle nelle tabelle esistenti: per un tentativo nuovo rifiuta proprietà fuori da id/code/description/color/archived per i tipi e id/typeId/kind/startTime/endTime/endDate per le voci. Codici 22023 / unmapped-type-field e unmapped-shift-field, senza riportare contenuti. Non si aggiungono colonne, non si eliminano proprietà silenziosamente e non si cambia la validazione privata già applicata. Il mapping completo degli extra resta un eventuale intervento di prodotto distinto, non viene finto tramite perdita di campi.

Rappresentazioni già definite dallo schema: archived assente è memorizzato false; timed usa start/end/end_day dell'intervallo validato dalla 008, compreso rollover implicito; all-day ha tutte le colonne temporali NULL, anche se il JSON forniva null espliciti. La lettura SQL esistente omette endDate uguale al giorno e attributi null e rende archived booleano esplicito. Giornate con array vuoto non hanno righe da memorizzare e quindi non compaiono nella mappa letta. Queste equivalenze rappresentative sono documentate, non una riscrittura dell'argomento JSON: il retry deve conservare il payload originario esatto come stabilito dalla 013. Non si effettua normalizzazione legacy o trim dei testi.

Gli ID testo rimangono esatti; calendar_id proviene dal parametro autorizzato, day dalla chiave canonica della mappa, position dall'indice zero-based degli array. L'ordine delle voci non viene ricavato da ora o ID. Gli indici fisici sparsi eventualmente preesistenti diventano le posizioni degli array letti, conservando lo stesso ordine visibile. Nessuna modifica a nome, proprietario, origin_id, created_at o access_revision: solo revision e updated_at del calendario vengono aggiornati. updated_at usa il massimo fra clock server e timestamp già presenti, senza andare indietro.

### Applicazione delle differenze e sigle attive

- Elimina solo i turni rimossi individuati dalla 012; non cancella/ripristina indiscriminatamente lo storico.
- Elimina tipi assenti dal catalogo proposto solo dopo la validazione 011, che permette la rimozione esclusivamente per attivi inutilizzati nello stato vecchio e senza riferimenti nuovi. Le FK rimangono attive.
- Prima degli upsert libera le sole sigle attive che cambiano chiave normalizzata o diventano archiviate. Il flag archived viene temporaneamente impostato true per quei record dentro la transazione, senza modificare i campi storici. Questo permette scambi di sigle fra inutilizzate e nuova versione con riuso sigla sotto l'indice unico immediato. Non è uno stato visibile a commit né un allentamento dei vincoli.
- Upsert dei tipi per ID con flag finali e ordine del catalogo; upsert dei turni per ID con campi/posizione validati. Una riga identica non viene aggiornata inutilmente, salvo gli eventuali passaggi necessari a liberare la sigla. I record storici invariati mantengono identità, relazione e dati.
- Incrementa una sola volta revision dalla base autorizzata e aggiorna updated_at; una guardia verifica che il contesto non sia mutato inaspettatamente. Inserisce operation_receipts con attore Auth, ID, tipo, calendario, hash interno e risultato minimo. Il CHECK della 013 resta l'unico formato della ricevuta save-calendar.

Un salvataggio nuovo a contenuto identico incrementa comunque una volta, come deciso nella 013; il replay della stessa operazione non incrementa o riscrive. Gli errori dei vincoli durante il mapping vengono convertiti in 22023 / snapshot-write-failed senza dettagli dei dati; gli errori di validazione/conflitto dei blocchi privati rimangono tali. Un mutamento inaspettato del contesto prima dell'UPDATE finale produce 40001 / save-context-changed e rollback. Non sono introdotti soglie o limiti arbitrari sul payload; misure operative rimangono necessarie prima dell'integrazione/rilascio.

### Storico, archiviati, risposta persa e concorrenza

Valgono esattamente i blocchi 011/012: definizioni usate nel vecchio stato immutabili, archiviazione con nuova versione/ID distinto, nessun nuovo collegamento ad archiviate, riattivazione con sigla libera. Le relazioni storiche ad archiviate possono restare e il confronto non promuove automaticamente gli invariati a candidati. Una coppia storica in sovrapposizione resta ammessa se non coinvolta da aggiunte/modifiche semanticamente rilevanti; non si impone una bonifica globale dello storico per un semplice salvataggio. Le modifiche rilevanti vengono controllate tramite la 010 su tutti gli altri turni proposti.

Il server mantiene operazione/calendario bloccati fino alla fine della stessa transazione. Due tentativi nuovi dalla stessa revisione devono dare un commit e un conflitto, anche a contenuti identici; duplicati con stesso autore/ID/payload devono produrre una sola revisione e ricevuta. Revoche future devono rispettare lo stesso lock calendario, come definito nella 013. Interventi amministrativi fuori protocollo non sono coperti da tale garanzia.

Se la risposta è persa dopo il commit, il client deve ritentare stesso ID e payload: la RPC ritorna il risultato storico prima di controllare l'accesso corrente. Anche un editor revocato può ottenere soltanto `{ok:true,revision}` del proprio commit precedente; non dati correnti o contesto privato. Una ricevuta assente dopo errore/timeout non prova immediatamente un rollback: nessuna rigenerazione automatica di ID o payload. La tabella permette lettura delle proprie colonne minime via RLS; la RPC read_calendar_operation_receipt della 006 resta limitata alla rinomina e non è stata modificata. Il nuovo writer non restituisce delta o hash.

### Test predisposti e limiti

`supabase/tests/014_calendar_snapshot_save.sql` esercita la RPC effettiva con ruolo authenticated e claim ordinarie nel motore scratch: owner/editor, dinieghi, medesimo contenuto e storico in sovrapposizione, replay, revisione obsoleta, payload diverso, scambio di sigle, versione archiviata e notte, eliminazioni lecite, dati del calendario invariati. Un trigger locale sulla sola ricevuta della prova solleva errore dopo i cambiamenti di tipi/turni/revisione; verifica snapshot/metadata invariati, ricevuta assente e successo dello stesso tentativo dopo rimozione del trigger. Copre campi extra rifiutati, riferimenti archiviati/storia protetti e scritture dirette negate.

`supabase/tests/support/snapshot-save-api-cases.mjs` prepara un calendario sintetico separato e usa esclusivamente JWT ordinari per provare autorizzazioni e salvataggi reali via Data API. SQL amministrativo serve solo alla fixture, al trigger di fallimento vincolato a calendario/operation_id e alla revoca/pulizia. Verifica proprietario/editor, viewer/estraneo/anonimo esclusi, storico/ordine/notti, versioni, esito/replay corrente e storico, payload/revisione in conflitto, proprietà extra, rollback reale della RPC e retry dopo rollback e revoca. Richieste parallele per revisione condivisa/duplicati attendono tutti gli esiti prima della pulizia. Un risultato HTTP viene deliberatamente ignorato, poi il commit osservato separatamente e il medesimo tentativo ritentato: è un modello di risposta persa, **non un guasto di rete reale**.

Il trigger/funzione di errore remoto ha nome univoco ed EXECUTE revocato ai ruoli API; viene sempre rimosso nel finally insieme alle righe dedicate. Pulizia acquisisce il lock calendario prima di cancellare i dati, poi verifica assenza di calendario, tipi, turni, membri, ricevute, trigger e funzione. Il runner generale mantiene inoltre la pulizia degli account sintetici e controllo dei residui. Se il collegamento o la pulizia falliscono, non si deve dichiarare cleanupComplete:true o ritentare operazioni indiscriminate: usare l'identificativo sintetico del run per esaminare i soli residui di prova.

SQL 014 registrato in run.sql, scoperto automaticamente da run-local.mjs. Run-api richiede ora 001–014 e grant attesi prima di creare account o fixture; nuova selezione --snapshot-save-only. Senza selettore esegue nuovo blocco, preparazione privata, rinomina e regressioni esistenti, con fixture dedicate rimosse prima dei vecchi test. Selezioni precedenti conservate. Nessun account, password, chiave o JWT in file tracciati/output condiviso; credenziali generate e mantenute in memoria dal runner esistente, nessuna email inviata.

Nessun test eseguito dall'assistente. PGlite non verifica Auth reale o PostgREST; i test JWT nuovi sono da eseguire dopo futura applicazione autorizzata e aggiornamento della cache schema PostgREST. HTTP parallelo non dimostra contesa deterministica sui lock. Restano aperti barriera a due connessioni, revoca concorrente durante attesa, guasti/timeout reali e prestazioni su grandi snapshot. Non dichiarare verificati questi casi dai soli test predisposti.

### Ordine delle verifiche e limite applicativo

Comandi locali in `supabase/README.md`, sezione «RPC atomica dello snapshot». Prima i risultati locali; solo dopo valutazione del dry-run remoto. Quando autorizzato, attesi solo 20261222001400_calendar_snapshot_save.sql e target turni-dev / duksuhxqrdbzqojnbjku. Nessun comando remoto o push della migrazione eseguito. I comandi Data API sono documentati per una fase successiva e non sono stati avviati.

La RPC backend sarà disponibile soltanto dopo applicazione autorizzata, ma l'app non la chiama: nessun comando cloud UI, adattatore di scrittura, modifica delle bozze o comportamento PWA introdotto. L'integrazione applicativa richiede un altro incarico e le verifiche di questo blocco.

## 37. Estensione isolata dell'adattatore — tentativi e replay, verifiche pendenti

### Stato e confine applicativo

Branch verificato `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d`. Le modifiche locali dei precedenti interventi sono preservate. Riesaminati AGENTS.md, piano, contratto persistence.js, cloud-read-adapter.js, cloud-persistence.js, persistence-router.js e contratto delle migrazioni 013–014. L'utente riferisce 014 applicata/allineata su turni-dev, **1074 test applicativi, 1067 controlli SQL locali e 418 controlli Data API superati**, fixture rimosse. Il §36 passa da verifica pendente a collaudo positivo riferito dall'utente, non una nuova esecuzione dell'assistente.

Un solo nuovo modulo runtime `src/services/cloud-save-adapter.js`, che compone createCloudReadAdapter senza modificarlo. La fabbrica createCloudSaveAdapter espone lifecycle/letture e un salvataggio esplicito isolato. Non è importato da cloud-session-provider/application-cloud o persistence; cloud-persistence.saveCalendarState resta denied/read-only e il router conserva il proprio blocco delle mutazioni. Non basta quindi introdurre il metodo per abilitare scritture nell'app. Nessuna modifica a SQL, IndexedDB, recupero o cache. Modulo fuori dal precache e non caricato dall'app: distribuzione/collegamento nel percorso applicativo richiederanno un nuovo incarico e l'eventuale aggiornamento cache pertinente.

### Tentativo esplicito e payload canonico

L'interfaccia nuova è deliberatamente distinta dalla chiamata automatica del confine di persistenza, che resta invariato:

1. setSession verifica accessToken e identità tramite il lettore Auth esistente. Nessun token amministrativo/configurazione segreta nuova. Nessun tentativo può essere preparato/inviato senza un'identità verificata corrente.
2. prepareSaveAttempt(calendarId, state, expectedRevision) seleziona i soli dati di persistenza shiftTypes/shifts dallo stato e restituisce `{ok:true,outcome:"prepared",context,attempt}`. Non fa richieste RPC e non significa salvataggio riuscito. L'handle congelato contiene soltanto operationId, calendarId, expectedRevision; il corpo resta privato in una WeakMap in memoria.
3. saveCalendarState(attempt) invia la RPC usando il JWT verificato dell'utente. Non accetta una nuova bozza/revisione come sostituzione del tentativo. replaySaveAttempt(attempt) è esplicito e richiede un tentativo già inviato; non crea un ID e non interroga il solo numero di revisione come se provasse il commit.

L'UUID del tentativo viene generato una volta con crypto.randomUUID; un generatore controllato è iniettabile nei test. Collisione o indisponibilità causano errore, non fallback debole o rigenerazione automatica. Gli UUID di trasporto calendario/operazione vengono rappresentati in minuscolo; gli ID testuali di turni/tipologie e tutti i contenuti restano esatti.

Il serializzatore ordina soltanto le chiavi data dell'oggetto e i nomi dei campi, conserva ordine degli array, stringhe/spazi/case, archived omesso, endDate esplicito/omesso e null all-day ammessi dal contratto. Non aggiunge default o date finali al JSON. I campi persistibili sono gli stessi della 014: proprietà extra dei record rifiutate, non scartate. Rifiuta strutture non plain, array sparsi, proprietà accessor/non enumerabili/simboli nei dati persistiti, tipi/ID/riferimenti duplicati o malformati e formati temporali cloud non validi, compreso anno 0000. Il risultato è serializzato una sola volta: modificare dopo la preparazione gli oggetti/array della bozza non cambia alcun invio o replay.

Riusa isUsableTypeRecord/normalizeTypeCode e getShiftInterval sui record copiati, con i controlli stretti del cloud su date e orari. Non impone nuovi limiti di lunghezza/quantità e non replica il controllo delle versioni o il confronto globale delle sovrapposizioni: lo storico e le autorizzazioni sono competenza del server sotto lock. I controlli JS sono feedback, non garanzia di accettazione o sostituzione di SQL/ICU.

Il corpo RPC contiene solo p_operation_id, p_calendar_id, p_expected_revision, p_shift_types e p_shifts. Fetch POST all'origine HTTPS configurata, Authorization Bearer del verificato corrente, apikey pubblicabile, cache:no-store, credentials:omit e redirect:error. Nessun JWT/password/email in handle, risultati, messaggi, log, URL o storage persistente. Le credenziali in memoria servono soltanto al trasporto verificato come nel lettore preesistente.

### Risultati, incertezza e idempotenza

- Conferma solo con HTTP riuscito e ricevuta esatta `{ok:true,revision}`: numero sicuro uguale alla revisione attesa+1, senza campi aggiuntivi. Restituisce ok:true, outcome:confirmed, revision/data, context, operationId e calendarId. È un esito storico del tentativo, non una prova che sia ancora l'ultima revisione corrente del calendario. Una conferma già nota può essere riutilizzata in memoria senza rete.
- PT409/calendar-revision-conflict: ok:false, revision-conflict, conflict:true e outcome:rejected. Operation-id-reused resta errore distinto. Nessuna nuova revisione, nuova operazione o rilettura/sovrascrittura automatica della bozza.
- Diniego SQL noto o errore di validazione noto: risultato rifiutato sanitizzato, senza riprodurre dettagli/payload del server. Il rollback SQL del tentativo corrente non annulla operazioni precedenti.
- Errore di rete, timeout, 429/5xx, risposta HTTP o JSON non riconoscibile o ricevuta malformata: outcome:uncertain, replayRequired:true; nessuna revisione confermata e nessun dato pubblicato. Il timeout copre anche il body JSON e si conclude anche se un trasporto controllato ignora abort.
- Un 401 non conferma nulla. Se segue una risposta già incerta, non risolve l'esito precedente e conserva l'incertezza. Richiede sessione nuovamente verificata, senza refresh/login automatico da questo modulo.

Non ci sono retry automatici. Lo stesso tentativo in volo è deduplicato sulla medesima Promise. Finché un esito resta incerto, un altro tentativo sullo stesso calendario non viene preparato o inviato; il replay dell'originale può risolverlo. Anche un handle diverso preparato prima del primo invio non può aggirare il blocco. Dopo un rifiuto definitivo si può preparare esplicitamente un nuovo tentativo con proposta/revisione riesaminate; il modulo non le decide da solo. Un tentativo fallito può essere ritentato identico esplicitamente quando appropriato, senza alterarne ID/payload.

Il replay invia esattamente il body memorizzato. Non ricostruisce la bozza da uno snapshot riletto e non interpreta l'incremento della revisione come prova che la propria operazione sia stata confermata: potrebbe aver scritto un altro autore. Nessuna coda offline persistente o modifica ai contratti delle ricevute SQL.

### Sessioni e risposte obsolete

Ogni invio cattura identità/generazione verificate e ha un AbortController proprio. Cambio contesto annulla la pubblicazione, anche se il trasporto o la lettura del body rispondono tardi ignorando abort. Restituisce stale-request senza dati di conferma; annullare una richiesta non dimostra l'annullamento del commit server.

La reautenticazione verificata dello **stesso** userId può conservare un tentativo incerto e consentire replay esplicito con JWT nuovo e body identico; nessun invio avviene durante la verifica. Un userId diverso, logout esplicito o invalidate distrugge gli handle e separa le proposte: neppure tornando successivamente al vecchio account vengono riabilitati. Una verifica Auth fallita non abilita richieste; il tentativo resta eventualmente quarantinato in memoria per una successiva verifica dello stesso utente, salvo logout/invalidate/cambio account. Nessuna credenziale tardiva sostituisce un contesto più recente.

isCurrent(result) deve essere controllato subito prima della pubblicazione, come per il lettore. Per le ricevute di salvataggio controlla anche l'ultima operazione inviata sul calendario, impedendo a una conferma vecchia di prevalere su un salvataggio successivo. Lo stato UI o il calendario attivo non vengono aggiornati dal modulo. La futura integrazione dovrà catturare anche il proprio contesto applicativo e preservare la bozza; i relativi coordinatori non sono modificati qui.

### Test predisposti e limiti

`tests/cloud-save-adapter.test.mjs`, con trasporto controllato: preparazione senza invio, canonicalizzazione e copia immutabile, JWT/headers, ricevuta validata, conflitti, risposta persa/illeggibile e replay identico, assenza di retry automatico, ID/revisione invariati, blocco di nuove operazioni con esito pendente, deduplica, timeout del trasporto e del body ignorando abort, risposta tardiva dopo cambio account, reautenticazione dello stesso utente, 401 dopo incertezza, invalidazione/logout, input malformato senza getter eseguiti o perdita di campi, storico non ripulito globalmente. Le guardie confermano router/persistenza readonly e assenza di import applicativo/precache del nuovo modulo.

Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito. I test nuovi non sono verifiche JWT/rete reali, PWA o uso della UI; i 418 controlli remoti riferiti appartengono al backend 014, non certificano questo adattatore. Nessun nuovo account/fixture remoto o email. Nessun commit/push.

Limite intenzionale: tentativi e payload esistono solo in memoria e l'handle non è serializzabile come capacità riutilizzabile; dopo reload, nuova istanza, logout/invalidate o passaggio ad altro account non è possibile recuperarli con questo microblocco. Un commit eventualmente già avvenuto resta valido sul server: non dichiararlo annullato e non inviare automaticamente una nuova operazione. Persistenza sicura dei tentativi, recupero dopo riavvio, integrazione provider/router/UI, verifica reale del nuovo percorso e distribuzione PWA sono fasi distinte, non introdotte implicitamente.

Comandi mirati e suite completa in `supabase/README.md`, sezione «Adattatore di salvataggio isolato». Nessuna migrazione o dry-run richiesti per questo intervento; fermarsi per i risultati dell'utente e un nuovo incarico prima dell'integrazione.

## 38. Collaudo Data API dell'adattatore di salvataggio — predisposto, non eseguito

### Stato e perimetro

Branch verificato `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d`. Le modifiche locali dei precedenti interventi sono preservate. Riesaminati AGENTS.md, piano, cloud-save-adapter.js e runner Data API. L'utente riferisce **67 test mirati e 1093 complessivi superati** per l'adattatore isolato; RPC 014 già applicata e collaudata via Data API. Il §37 passa da test controllati pendenti a esito locale positivo riferito dall'utente; non è un esito del nuovo collaudo reale del modulo e non è una nuova esecuzione dell'assistente.

Un solo intervento nel runner/casi/documentazione. Nessuna modifica dell'adattatore effettivo: senza eseguire il collaudo non è stato dichiarato un difetto riprodotto. Migrazioni applicate, SQL, IndexedDB, recupero, cache, router/provider applicativo e UI invariati. Nessun test, build, server, browser o comando remoto eseguito; nessun account/fixture remoto o email creato/inviata dall'assistente, nessun commit/push.

### Composizione del collaudo

`supabase/tests/support/cloud-save-adapter-api-cases.mjs` usa createCloudSaveAdapter effettivo con origine/chiave pubblicabile passate dal runner, che mantiene target fisso di sviluppo e preflight di migrazioni 001–014, RLS/grant e accesso privato. Riutilizza i quattro account sintetici confermati e le sessioni JWT ordinarie già create/verificate da run-api. Ogni istanza riconferma la propria identità attraverso setSession e Auth reale; nessuna chiave admin viene fornita all'adattatore.

Un calendario dedicato con nome/UUID sintetici appartiene al proprietario; vengono aggiunte soltanto appartenenze editor/viewer. L'estraneo resta escluso. SQL amministrativo serve esclusivamente a preparazione e rimozione della fixture, non a dimostrare autorizzazioni o successi utente. Tutti gli invii e le letture del collaudo passano dall'adattatore con JWT ordinari; una verifica aggiuntiva della ricevuta usa Data API e JWT dell'autore. Non sono installati nuovi trigger, helper SQL o wrapper pubblici per questa prova.

Casi predisposti, ancora da eseguire:

1. Sessione richiesta e identità Auth reale per owner/editor/viewer/stranger. Owner legge snapshot vuoto con revisione coerente nei due campi revision/calendar.revision.
2. Owner prepara e salva tipi/turni tramite l'adattatore: due voci nello stesso giorno in ordine non cronologico, turno notturno con endDate omesso. Lettura successiva verifica dati, ordine, origine, flag archived canonico e rollover, insieme alla revisione confermata.
3. Nuovo tentativo owner: la RPC reale viene completata e la ricevuta riconosciuta nel trasporto di prova, poi viene scartata la risposta. L'adattatore deve dichiarare soltanto incertezza, senza revision/data di successo, senza retry automatico e senza sostituire l'operazione.
4. Una lettura ordinaria separata verifica che il server abbia già committato. Questo non sblocca da solo l'incertezza dell'adattatore. Replay esplicito dello stesso handle restituisce la conferma con revisione originaria; i due body in memoria devono essere identici, inclusi ID e revisione attesa. Data API conferma una sola ricevuta minima dell'autore.
5. Editor usa una revisione obsoleta: conflitto mappato senza conferma o retry automatico. Un nuovo tentativo esplicito su base corrente salva correttamente e la lettura editor conferma dati/revisione.
6. Viewer legge ma non salva; stranger non legge il calendario e non salva. Entrambi possono preparare localmente un payload valido, ma il server deve negarlo e l'adattatore deve restituire calendar-unavailable/rejected senza revisione. Snapshot owner dopo conflitto/dinieghi invariato.
7. Istanza distinta owner avvia un salvataggio; la risposta è trattenuta **dopo il commit reale**. Passaggio a JWT verificato dell'estraneo annulla pubblicazione e handle: il vecchio risultato deve essere stale-request senza dati/revisione confermata, senza sostituire contesto o dati del nuovo utente. Rilascio della risposta tardiva non cambia il risultato.
8. Estraneo continua a ricevere null sulla lettura; tornando al proprietario l'handle precedente non viene riabilitato. Un'altra istanza owner legge il commit già avvenuto, verificando che annullare il contesto client non sia stato spacciato per rollback server.
9. Pulizia in finally: rilascio dei ritardi, setSession(null) sugli adattatori per eliminare credenziali/capacità locali, attesa dei tentativi, chiusura del trasporto di prova. SQL acquisisce il lock calendario e cancella ricevute, turni, tipi, membri e calendario; query successiva verifica zero residui. La pulizia generale conserva inoltre la rimozione/verifica degli account e delle fixture base del runner.

### Simulazioni controllate e segreti

createSaveAdapterProbeTransport è soltanto uno strumento dei test: inoltra fetch all'origine esatta e agli endpoint Auth/catalogo/snapshot/save previsti, senza query/hash/credenziali URL o endpoint admin. Può perdere una risposta di salvataggio una sola volta **solo se il server ha risposto con ricevuta valida di successo**, oppure trattenere una ricevuta reale fino al rilascio. Errori HTTP o di trasporto non vengono trasformati in successi; le attese di errore vengono risolte per consentire la pulizia.

Il controllo di perdita avviene dopo il completamento osservato dell'HTTP: non è una disconnessione fisica, un timeout reale o una prova della semantica di annullamento della richiesta su PostgREST. Il ritardo del cambio account è introdotto nel trasporto JS dopo una risposta valida del server; non dimostra race non controllate su un dispositivo/PWA. Questi limiti rimangono espliciti.

Il trasporto memorizza soltanto body sintetici per confrontare i replay, non gli header con JWT. Non li stampa o scrive su file e li elimina alla chiusura. Password e JWT restano in memoria nel runner già esistente; output/errori mantengono le protezioni sanitizzate. Nessuna chiave, credenziale o dato reale nuovo nel repository. Non si logga HAR o URL Auth con parametri.

`tests/cloud-save-adapter-probe.test.mjs` aggiunge cinque verifiche locali di questo meccanismo con fetch finto: perdita una sola volta, body identico e header non registrati; errore RPC non simulato come commit; ritardo dopo ricevuta e rilascio; errore/attese di pulizia risolti; origine/endpoint limitati e chiusura che libera le attese. Importare il file non esegue il collaudo remoto, non crea utenti o fixture e non avvia server.

### Runner, esecuzione differita e limiti

Nuovo selettore `--save-adapter-only`: mantiene preflight, controlli Unicode, account/fixture base e cleanup, eseguendo solo il blocco dell'adattatore. Selettori precedenti conservati. Senza selettore il nuovo blocco viene eseguito prima degli altri: il suo calendario dedicato viene rimosso prima delle regressioni esistenti, così non ne modifica cataloghi/conteggi/ruoli. Il target viene registrato anche nella lista di cleanup generale come protezione aggiuntiva.

Nessun test eseguito dall'assistente; nessun risultato o conteggio remoto nuovo attribuito al codice predisposto. Prima si eseguono i test locali di probe/adattatore e suite, poi l'utente potrà avviare separatamente il runner reale. Non serve una nuova migrazione o un dry-run dello schema per questo intervento. Comandi distinti in `supabase/README.md`, sezione «Collaudo Data API dell'adattatore isolato».

Restano fuori ambito integrazione provider/router/UI, cache/distribuzione PWA, recupero persistente dei tentativi dopo reload, guasti fisici/timeout reali, prestazioni e prove su dispositivo. La funzione di test non prova direttamente la concorrenza SQL deterministica già aperta nel §36. Se una futura esecuzione rivela un difetto del modulo, andrà riprodotto con un test locale mirato prima della correzione; non si anticipa un fix senza evidenza. Fermarsi per i risultati dell'utente.

## 39. Router: percorso esplicito di salvataggio cloud (v69, da verificare)

### Stato e confine

Branch `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d` confermati; modifiche locali conservate. L'utente riferisce **1098 test applicativi, 112 controlli Data API mirati e 466 complessivi superati**, `cleanupComplete:true`. Il collaudo del §38 e la RPC 014 sono quindi positivi secondo il resoconto ricevuto; non sono esecuzioni dell'assistente né verifiche di questa integrazione.

Letti istruzioni, contratto persistence, router, application-context, authentication-lifecycle, provider e controllori locali (`active-calendar`, `manual`, `edit-config`). I controller esistenti possono ripristinare lo stato applicato e conservare proposte su errore; non comprendono ancora un esito cloud incerto. Non devono essere collegati direttamente al nuovo percorso prima di un incarico dedicato.

### Capacità separata e opzionale

`createPersistenceRouter` e `createApplicationPersistence` accettano `cloudSaveAdapter`, di default null. Espongono `cloudSave` con prepareSaveAttempt / saveCalendarState / replaySaveAttempt / isCurrent. L'adattatore deve essere già autenticato tramite il suo lifecycle: il router non riceve JWT, non effettua login, non duplica PKCE/Auth e non collega il writer al provider ordinario. La configurazione applicativa predefinita NON inietta il writer.

Il percorso legacy `persistence.saveCalendarState(id,state,revision)` resta invariato: IndexedDB in locale, read-only nel cloud. Anche create/rename/delete/import/origin/inizializzazione, canWrite e controlli UI restano invariati. Nessun fallback cloud verso IndexedDB. Nessun comando UI nuovo.

La preparazione richiede contesto applicativo cloud corrente con calendario selezionato e ruolo owner/editor; l'identità dell'adattatore deve coincidere con quella applicativa. Il calendario passato deve coincidere esattamente con quello selezionato. Il ruolo è una guardia client: la RPC resta l'autorità dei permessi, compresa revoca concorrente. Preparazione delegata al serializzatore già collaudato, senza rete di salvataggio; payload privato congelato una volta nell'adattatore. L'handle router, congelato e riconosciuto per identità in WeakMap, conserva calendarId, operationId e expectedRevision. Copie/handle di un'altra istanza sono rifiutati.

Invio e replay delegano sempre l'handle originale allo stesso adattatore, senza ricostruire il payload dalla bozza corrente e senza generare UUID nuovi. Il router conteggia l'operazione in busy; il lifecycle esistente blocca le transizioni normali concorrenti. Lo stesso tentativo in volo è deduplicato. Scadenza/invalidazione urgente o cambio diretto di contesto sono intercettati prima della pubblicazione, senza promettere rollback server.

### Contratto per il futuro controller

| Esito | Azione consentita |
| --- | --- |
| `outcome:prepared` | Conservare handle e proposta. Non avanzare revisione, non mostrare successo. |
| `ok:true,outcome:confirmed` | Verificare immediatamente `cloudSave.isCurrent(result)`; soltanto allora pubblicare la proposta corrispondente e avanzare la revisione a result.revision. |
| `code:revision-conflict,conflict:true,outcome:rejected` | Conservare dati modificati/revisione di partenza; proporre un riallineamento esplicito. Nessuna sovrascrittura o nuova operazione automatica. |
| `outcome:uncertain,replayRequired:true` | Conservare handle/proposta/revisione; usare replaySaveAttempt con LO STESSO handle. Non preparare un nuovo ID e non dedurre conferma da una semplice rilettura. |
| `stale-request` | Non pubblicare né modificare lo stato del nuovo contesto. Dopo un tentativo invocato l'esito è conservativamente incerto: non dichiarare annullato un eventuale commit. |
| `outcome:not-sent` | Preparazione/guardia fallita, nessuna conferma. Correggere il contesto o l'input prima di decidere un invio. |

Le conferme passano soltanto con ricevuta corrente dell'adattatore, ID calendario/operazione corrispondenti e revisione attesa+1. Il router restituisce contesto applicativo e custodisce privatamente il risultato originale per il doppio controllo. `isCurrent` riconosce solo il risultato effettivamente emesso dal router: anche dopo await va ricontrollato subito prima della pubblicazione. Cambio calendario/account/generazione e un'operazione successiva rendono inutilizzabile una vecchia conferma. Una ricevuta conferma il tentativo storico, non che nessun altro abbia scritto successivamente sul server.

Il router non possiede né modifica lo stato UI: non avanza da solo calendarRevision, non svuota proposte e non scrive cache locali. Se la bozza viene editata dopo la preparazione, la conferma riguarda la copia originaria: il futuro controller deve mantenere distinta quella proposta dalle modifiche successive. Il payload del replay resta identico.

### Limiti intenzionali

Il tentativo è vincolato alla generazione applicativa e a quella verificata dell'adattatore catturate alla preparazione. Non viene riassociato automaticamente dopo refresh, selezione di un altro calendario (anche tornando al precedente), logout o cambio account. Un eventuale commit resta valido sul server; il recupero attraverso un nuovo contesto o dopo reload richiede un contratto dedicato, non un nuovo ID automatico. Il recupero qui supportato è replay nello stesso contesto ancora valido. Tentativi/payload sono solo in memoria, nessuna coda persistente o storage credenziali nuovo.

### Test predisposti e distribuzione

`tests/persistence-router-save.test.mjs` usa il vero adattatore con trasporto controllato: conferma/pubblicazione, proposta invariata, risposta persa/replay identico, conflitto, deduplica/busy, cambio calendario/account, scadenza dal lifecycle, risultati vecchi, guardie ruolo/identità/selezione, input e handle invalidi, replay prima dell'invio, forwarding e fallimenti locali, confine predefinito disabilitato. Le regressioni IndexedDB restano nei test contrattuali esistenti. Non sono nuovi test Data API o prove di UI/dispositivo.

Cache **turni-gloria-v69**, stesse **55 risorse**, per distribuire persistence.js/router già precacheati; nessun import o precache del cloud-save-adapter e nessuna modifica a strategia/attivazione SW. Test SW aggiornato. Nessuna migrazione o operazione remota.

Comandi PowerShell da eseguire a cura dell'utente, prima mirati e poi completi:

```powershell
node --test tests/persistence-router-save.test.mjs tests/persistence-router.test.mjs tests/cloud-save-adapter.test.mjs tests/cloud-persistence.test.mjs tests/persistence-contract.test.mjs tests/authentication-lifecycle.test.mjs tests/service-worker.test.mjs
node --test
```

Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito dall'assistente. Nessun commit/push. Restano da verificare i nuovi test e, dopo un incarico di attivazione separato, l'integrazione dei controller, la sincronizzazione del writer col lifecycle ordinario e il percorso effettivo browser/PWA.

## 40. Bootstrap del writer verificato (v70, da verificare)

### Stato

Branch `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d` confermati; modifiche locali conservate. L'utente riferisce **89 test mirati e 1110 complessivi superati** per il router del §39. RPC 014, adattatore isolato e collaudo Data API restano riferiti ai risultati già comunicati. Non sono esecuzioni dell'assistente o prove di questo collegamento.

### Collegamento circoscritto

Il bootstrap effettivo è composto da application-cloud.js e dal singleton applicationPersistence in persistence.js; non esiste un cloud-bootstrap.js. createCloudSessionProvider compone ora createCloudSaveAdapter al posto del solo createCloudReadAdapter. Il writer include lo stesso lettore e riutilizza le API verificate esistenti: nessuna seconda sessione Auth né terza verifica dell'utente aggiunta al login. Auth verifica accesso e identità, poi l'adattatore verifica la stessa identità prima di rendersi disponibile. Le credenziali rimangono private in memoria; nessun token viene esposto a router, handle, risultati, log o storage.

Il provider espone prepareSaveAttempt / saveCalendarState / replaySaveAttempt; applicationCloud inoltra la capacità senza consegnare l'istanza o il JWT. Il singleton applicationPersistence inietta applicationCloud sia come provider di lettura sia come cloudSaveAdapter del percorso esplicito già implementato. La fabbrica generica createApplicationPersistence conserva l'iniezione opzionale: istanze che non passano il writer restano senza capacità di salvataggio, come prima.

Le mutazioni legacy del router e cloud-persistence restano negate; application-context.canWrite continua a essere false nel cloud. app.js, calendar-permissions e i controller Inserimento/Modifica/Tipologie non cambiano e non invocano cloudSave. Nessun bottone o flusso di scrittura viene abilitato. Avvio ancora locale e senza richieste di rete; creazione dell'adattatore non autentica né salva automaticamente.

### Identità, generazione, risultati tardivi

Il provider associa ogni handle a userId e generazione verificati mediante WeakMap privata. Clear del lifecycle (logout, signIn, refresh, invalidate) elimina gli handle e le conferme precedenti e chiude la sessione dell'adattatore: i tentativi in volo vengono invalidati senza attendere un trasporto che ignori abort. La connessione asincrona esistente conserva i ticket di generazione: un login/una verifica precedente non può installare un writer nel nuovo account.

La preparazione restituisce il contesto provider, così il router può confrontarlo con lo stesso provider usato dall'application-context. Durante invio/replay il provider ricontrolla la generazione e l'identità prima di pubblicare una ricevuta. Le conferme hanno una mappatura privata verso la ricevuta dell'adattatore: isCurrent controlla anche che sia ancora l'ultima operazione inviata su quel calendario. Copiare il risultato non crea una capacità valida. Il router aggiunge il proprio vincolo di calendario selezionato e generazione applicativa e ricontrolla immediatamente prima di emettere la conferma.

Cambio calendario/backend invalida la pubblicazione nel router; logout/cambio account/refresh/invalidate invalidano anche la capacità del provider. Non è consentito adottare un handle da un'altra istanza/provider, anche con uguale userId/generazione numerica. applicationCloud non permette riconfigurazione/sostituzione del provider già configurato. Una risposta tardiva non cambia il contesto corrente e non dimostra rollback del commit remoto. Un 401 del writer chiude anche il contesto Auth ordinario verificato, senza refresh o reinvio automatici.

### Tentativi incerti e revisione applicativa

Finché il contesto originario resta attivo, un errore incerto conserva l'handle privato, payload, expectedRevision e operationId: replay esplicito dello stesso handle, mai un nuovo ID automatico. Letture di catalogo/snapshot nello stesso contesto non cancellano il tentativo incerto e non lo confermano. Proposta e modifiche successive restano del controller; bootstrap, provider e router non le sovrascrivono o scartano.

La sola ricevuta valida rende disponibile result.revision, e solo cloudSave.isCurrent(result) nel contesto applicativo corrente ne autorizza la pubblicazione. Non viene introdotto alcun aggiornamento automatico dello stato UI: il futuro controller dovrà avanzare la propria revisione e pubblicare la proposta corrispondente soltanto dopo questo controllo, come al §39. Conflitto e incertezza non espongono una revisione confermata. Gli editor esistenti non vengono adattati implicitamente a questi nuovi esiti.

Limite mantenuto: refresh/sessione nuova, calendario diverso (anche tornando al precedente), logout, altro provider o reload terminano il contesto recuperabile di questo blocco. Eventuali commit già avvenuti restano validi; nessun riavvio del tentativo con nuovo ID è automatico. Persistenza sicura dei tentativi e recupero attraverso contesti diversi restano separati. La protezione delle richieste concorrenti/lifecycle continua a usare boundary.busy già previsto; scadenza urgente invalida la pubblicazione anche durante un invio.

### Distribuzione e verifiche predisposte

Cache **turni-gloria-v70**, **56 risorse**: aggiunto cloud-save-adapter.js al precache perché è ora un import del provider applicativo. Nessuna modifica alla strategia rete-prima/offline o all'attivazione differita, né all'esclusione del callback/Auth/API. Callback recovery e sessione temporanea non importano il writer. Aggiornato il test SW e superata la precedente guardia statica che imponeva l'assenza del writer nel provider/precache: rimane il test funzionale del blocco delle mutazioni legacy.

`tests/cloud-writer-bootstrap.test.mjs` predispone 14 test con il bootstrap reale (facade/provider/Auth/adattatore/router) e trasporto controllato: avvio senza rete, capacità esplicita e ricevuta, revisione/proposta invariata fino alla conferma, perdita risposta e replay identico, letture senza perdita del tentativo, conflitto, logout, account diverso, cambio calendario durante il body, refresh/invalidate/backend, altra istanza, verifica Auth tardiva, expiry dal lifecycle e regressione locale/read-only, 401/ricevuta invalida, validità delle conferme e facade non configurata. Sono test controllati, non nuove prove JWT/rete reali, UI o dispositivi.

Comandi PowerShell da eseguire a cura dell'utente:

```powershell
node --test tests/cloud-writer-bootstrap.test.mjs tests/cloud-session-provider.test.mjs tests/cloud-provider-hardening.test.mjs tests/cloud-lifecycle-integration.test.mjs tests/persistence-router-save.test.mjs tests/persistence-router.test.mjs tests/cloud-save-adapter.test.mjs tests/authentication-lifecycle.test.mjs tests/persistence-contract.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito dall'assistente. Nessun SQL, IndexedDB, recupero password o flusso editor modificato; nessun commit/push. I nuovi test, bootstrap/distribuzione reali e compatibilità PWA restano da verificare; le prove Data API precedenti non certificano questo collegamento applicativo. Attendere i risultati dell'utente prima di attivare qualsiasi scrittura UI.

## 41. Modifica cloud: custodia preliminare della proposta, comando NON abilitato

### Esito dell'analisi e punto di arresto autorizzato

Branch `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d` confermati; tutte le modifiche locali conservate. L'utente riferisce **120 test mirati e 1124 complessivi superati** per il bootstrap v70. RPC 014 e adattatore sono già collaudati con JWT reali secondo gli esiti precedenti; nessuna nuova esecuzione dell'assistente.

Esaminati AGENTS, piano, Design System, specifica motion, persistence/router/provider e guardie dei ruoli. In edit-config.js il gestore saveEdit costruisce la proposta, la applica temporaneamente a state.shifts e chiama saveState; su qualunque !ok ripristina originalShifts. Gestisce conflitto locale e valori ancora nei campi, ma non outcome:uncertain, handle persistente del tentativo o comando di replay. resetTransientState e le conferme di uscita possono eliminare i valori transitori. Il generico saveState di active-calendar avanza la revisione sul successo, senza custodire un tentativo cloud dell'editor.

Non esiste quindi ancora un modo sicuro per collegare quel comando a un salvataggio cloud incerto. Come richiesto, questo intervento realizza **soltanto il supporto preliminare** e si ferma: nessuna attivazione del flusso verticale, pulsante o nuovo percorso di navigazione. Editor, app.js, lifecycle, ruolo viewer, canWrite e guardie legacy restano invariati.

### Custode isolato

Nuovo src/services/cloud-edit-proposal.js, createCloudEditProposal({state,boundary}), con prepare / save / replay / getProposal / hasPendingChanges / leave. Non è importato da editor, bootstrap o app; non è nel precache o nell'artefatto statico basato sul grafo degli import. Nessun aggiornamento cache necessario: resta **v70, 56 risorse**. Nessuna nuova UI, live region, dialogo, focus o animazione; nessun nuovo parametro motion.

prepare richiede owner/editor nel contesto cloud selezionato e la stessa identità calendario dello stato. Fa una copia separata di shifts/shiftTypes e sostituisce **una sola voce esistente**, con stesso ID, stessa data, stesso kind e stessa posizione. Non abilita cancellazione, creazione, spostamento o cambio modalità. Riusa regole locali di tipologie attive, conservazione della tipologia corrente archiviata, intervalli e findShiftConflicts con excludeId. La validazione canonica e l'autorizzazione SQL restano quelle di router/adattatore/RPC. Nessuna correzione silenziosa della proposta o migrazione.

Il custode mantiene privatamente snapshot base, proposta, originale, revisione e handle router. getProposal restituisce copie, non riferimenti al payload usato per il replay, e non espone la proposta quando il contesto è cambiato. Nessun JWT/password o persistenza su disco. Gli oggetti dei campi/form non vengono trattenuti. La prima prepare non invia richieste e non pubblica dati.

### Esiti e pubblicazione

- Durante save: nessuna mutazione di state. Doppio clic o replay concorrente condividono la stessa Promise.
- Successo: occorrono ricevuta confirmed corrente, ID/revisione corrispondenti e stato base ancora identico. Solo allora vengono installati snapshot e revisione insieme, senza await fra verifica finale e assegnazioni. Una seconda chiamata non reinstalla i dati né incrementa di nuovo la revisione.
- Conflitto: stato pubblicato invariato, originale e proposta conservati con status:conflict. Nessun riallineamento o salvataggio automatico. Il futuro controller dovrà mostrare/confrontare quei valori e chiedere un'azione esplicita dopo una rilettura; questo pannello NON è implementato qui. save/replay su conflitto richiedono revisione esplicita della proposta invece di reinviare alla cieca.
- Incertezza: stato/revisione invariati; status:uncertain custodisce l'handle originale. save non crea una nuova operazione e chiede replay; replay invia esattamente il tentativo già preparato. Nuova prepare bloccata finché il custode conserva la proposta. Nessuna deduzione di commit dal solo incremento di revisione.
- Cambi di calendario/account/generazione/backend o cambiamenti dello snapshot base durante l'attesa: nessuna pubblicazione tardiva. Annullare la presentazione o invalidare il contesto non promette rollback server. L'account successivo non può leggere la proposta vecchia attraverso getProposal.

### Uscita mentre l'esito è incerto

Nel supporto futuro, finché lo stesso contesto resta attivo, mantenere la stessa istanza per tornare alla proposta e consentire replay. leave è una **scelta esplicita di abbandono della memoria**, non un annullamento della richiesta remota: restituisce mayHaveCommitted quando il tentativo potrebbe essere stato committato. Invalida la pubblicazione anche se la risposta arriva dopo.

Se si abbandona dopo un esito incerto, l'adattatore conserva il blocco save-outcome-pending: il custode non lo cancella e non può generare una nuova operazione sostitutiva. Il recupero dello stesso tentativo richiede mantenere l'istanza prima dell'abbandono. Logout/cambio contesto/reload terminano il recupero in memoria secondo il §40; il commit server può comunque essere avvenuto. Non esiste ancora recupero persistente dopo uscita/reload.

Poiché il custode NON è collegato alla UI, le attuali conferme di scarto non vengono presentate come sufficienti per questo caso. Prima di abilitare il comando occorrono messaggio specifico sull'incertezza, conservazione della stessa istanza durante la navigazione consentita, scelta esplicita di uscita e gestione del focus/annunci. Non collegare leave automaticamente a un semplice back, a uno scarto generico o a un reset di campi.

### Test scritti e passi successivi

Nuovo tests/cloud-edit-proposal.test.mjs: proposta copiata/immutabilità, applicazione singola confermata, incertezza/replay identico, conflitto e valori conservati, doppio clic, ruoli e guardie, identità/kind/tipologie archiviate/intervalli, cambio contesto/account, uscita pendente/incerta, base mutata, assenza di effetti DOM/focus e isolamento dall'app. I test focus qui verificano la non interferenza del supporto DOM-free; non certificano la gestione futura del focus nell'editor cloud. Le prove esistenti di Modifica locale/focus restano in manual-types.test.mjs. Nessuna prova browser, tattile, screen reader o PWA svolta.

Comandi PowerShell a cura dell'utente:

```powershell
node --test tests/cloud-edit-proposal.test.mjs tests/manual-types.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/persistence-router-save.test.mjs tests/cloud-save-adapter.test.mjs tests/persistence-contract.test.mjs
node --test
```

Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito. Nessun SQL, IndexedDB, flusso editor esistente o cache modificato. Nessun commit/push. Attendere esiti e nuovo incarico prima dell'integrazione nel controller, messaggi/focus, riallineamento guidato o abilitazione del solo comando owner/editor.

## 42. Modifica: integrazione del custode nel controller, Salva cloud disabilitato (v71)

### Stato e condizione di abilitazione

Branch `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d` confermati; modifiche locali conservate. L'utente riferisce **176 test mirati e 1136 complessivi superati** per il supporto del §41; non sono risultati della nuova integrazione.

Letti AGENTS, piano, Design System, specifica motion, supporto, controller, contratto di persistenza, router/bootstrap e guardie dei ruoli. index.html ha soltanto Salva modifica: nessuna azione dedicata di replay/verifica dell'esito, nessuna presentazione cloud di conflitto e riallineamento che custodisca la proposta. Le conferme generiche di scarto non spiegano un commit incerto. Si applica quindi la condizione dell'incarico: **integrare il controller senza abilitare il comando UI**.

### Collegamento effettivo

createEditController accetta un sesto parametro opzionale `{cloudBoundary}`. Il bootstrap app.js passa applicationPersistence solo a Modifica; Inserimento, Tipologie, eliminazioni, catalogo e altre mutazioni non vengono collegate al writer. Il controller crea una sola istanza di createCloudEditProposal e la custodisce per tutta l'attivazione: proposta/handle incerti non sono variabili locali del singolo click.

API tecnica controller.cloudEdit: prepare legge i campi del solo turno caricato e costruisce il candidato con le regole notturne esistenti; save e replay delegano al custode, senza toccare il salvataggio legacy. getProposal restituisce copie dei valori custoditi; restoreProposal ripristina esplicitamente quei valori nei campi senza inviare richieste o spostare arbitrariamente il focus. Questi metodi non hanno pulsanti o listener utente associati.

prepare richiede un turno caricato nel contesto catturato ancora corrente. Ruolo owner/editor, identità, data, kind, intervalli e autorizzazione server restano controllati nei livelli esistenti. Il lettore non prepara tentativi. Save/replay concorrenti condividono la stessa Promise anche nel controller. Replay usa sempre l'handle preparato, mai i campi eventualmente cambiati dopo la preparazione; nessun nuovo ID automatico.

Il custode applica dati/revisione una sola volta dopo ricevuta valida e contesto corrente. Il controller aggiorna soltanto il riferimento dei campi già salvati e soltanto per l'operazione/turno correnti. Se i campi sono stati modificati dopo prepare, restano una bozza distinta dalla proposta appena confermata. L'API tecnica non apre Completamento, non avvia motion e non annuncia un successo UI: questo comportamento va collegato solo dopo i percorsi di recupero richiesti.

### Navigazione, conflitto e invalidazione

hasPendingChanges comprende anche il tentativo custodito. Il ritorno alla Preparazione e al medesimo turno conserva proposta/handle; una selezione di un turno diverso o di una modalità diversa non passa attraverso lo scarto generico mentre il tentativo è irrisolto. resetTransientState restituisce false nello stesso contesto con proposta pendente e non la cancella. Il futuro percorso di uscita deve rispettare questo esito: le navigazioni generiche non sono ancora una UI sufficiente per un invio cloud incerto.

Dopo conflitto, getProposal conserva originale/proposto e restoreProposal può rimettere i valori nei campi senza ritentare la scrittura. Non è stato inventato un riallineamento automatico: manca ancora la sequenza UI di rilettura/confronto/nuova azione esplicita, con gestione del turno scomparso o cambiato. Su incertezza solo replay esplicito può recuperare l'esito; save chiede replay e non prepara un sostituto.

Cambio calendario/account/logout/generazione invalida la pubblicazione tramite router/custode. Quando il contesto è cambiato o lo stato attivo è stato svuotato, il reset pulisce la memoria privata e i campi, senza rendere la proposta del vecchio utente visibile al nuovo. La riapertura riconosce anche un vecchio contesto con lo stesso ID calendario. Una pulizia tecnica non dichiara annullato il commit remoto; recupero dopo logout/uscita definitiva/reload resta fuori contratto (§41). Nessun refresh o reinvio automatico.

### Stato UI e ciò che manca

Salva modifica è esplicitamente disabled in cloud/mancanza di contesto, per owner/editor/viewer. applyCalendarPermissions e il controller mantengono questa regola; il listener saveEdit rifiuta il cloud anche se invocato programmaticamente. Anche il listener di eliminazione non devia verso un salvataggio cloud. canWrite, guardia globale e API legacy restano invariati. In locale il pulsante e il percorso precedente continuano a usare saveState/IndexedDB.

Prima di rendere utilizzabile Salva cloud occorrono:

1. Azione comprensibile «Verifica esito» collegata esclusivamente al replay originale, con stato occupato, annunci e focus appropriati.
2. Percorso di riallineamento dopo conflitto: rilettura, confronto senza scarto, turno scomparso/ambiguo e nuova proposta approvata esplicitamente; niente replay automatico del conflitto.
3. Gestione accessibile dell'uscita incerta, con scelta esplicita e spiegazione del possibile commit; navigazione che rispetti il rifiuto del reset, senza perdere la bozza.
4. Pubblicazione UI del completamento solo dopo conferma corrente, con comandi/focus coerenti e guardie limitate alla sola modifica owner/editor.

Questi punti NON sono implementati o dichiarati verificati. Il flusso verticale non è quindi utilizzabile dall'interfaccia.

### Cache e test scritti

Cache **turni-gloria-v71**, **57 risorse**: cloud-edit-proposal.js è ora importato da edit-config.js e incluso nel precache. Strategia rete-prima/offline e attivazione differita invariate. Nessuna modifica SQL, IndexedDB, recupero password o profili motion. Test SW e vecchia asserzione d'isolamento del custode aggiornati alla composizione attuale.

Nove nuovi casi in manual-types.test.mjs, con DOM controllato e adattatore/router effettivi su trasporto finto: pulsante cloud bloccato, conferma singola, custodia/replay dopo Back e reset, conflitto/ripristino campi/focus, doppio clic, cambio turno, cambio calendario/account/logout, ruoli e nuovi valori digitati dopo prepare. Incluso salvataggio locale con boundary iniettato e completamento precedente. Test calendar-permissions estesi al disabled di saveEdit; i test contrattuali IndexedDB esistenti restano nella verifica mirata. Sono test scritti, non eseguiti: non certificano browser, screen reader, PWA, tastiera mobile o un collaudo Data API nuovo del controller.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-edit-proposal.test.mjs tests/calendar-permissions.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/persistence-router-save.test.mjs tests/persistence-contract.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito dall'assistente. Nessun commit/push. Attendere risultati e nuovo incarico sui percorsi UI mancanti prima dell'abilitazione.

## 43. Modifica: verifica esplicita dell'esito incerto e uscite (v72)

### Stato

Branch `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d` confermati; modifiche locali conservate. L'utente riferisce **208 test mirati e 1145 complessivi superati** per l'integrazione v71. Nessun risultato nuovo viene attribuito a questo intervento.

Letti AGENTS, piano, Design System, specifica motion, controller/custode, dialoghi esistenti, navigazione e guardie bozze. Un solo microintervento di recupero dell'incertezza: **Salva cloud resta disabilitato**, e il riallineamento dei conflitti non viene introdotto. Nell'uso normale non esiste ancora un primo invio cloud dal pulsante: lo stato qui implementato si attiva quando il controller ha un tentativo incerto (per esempio attraverso la sua API tecnica nei test), pronto per il futuro flusso autorizzato.

### Presentazione e replay

index.html aggiunge una card nel pannello Modifica, fuori dalle regioni clonate per Shared Axis/Fade Through. Una sola live region polite/atomica comunica esito non confermato, verifica in corso, conferma o necessità di ricaricare. Nessuna credenziale, ID tecnico o payload nei messaggi. Usa card, controlli e colori esistenti; disclosure/testo immediati e statici, senza nuove animazioni o parametri, indipendenti dal movimento ridotto. Non cambiano i profili dei dialoghi approvati.

«Verifica esito» chiama soltanto controller.cloudEdit.replay sull'handle custodito: stessi operationId, expectedRevision e body. Niente nuova prepare, nuovo ID, risalvataggio o polling automatico. Il comando è disabilitato durante la richiesta e il controller mantiene la deduplica anche per eventi sintetici. Gli esiti ancora incerti lasciano campi/proposta disponibili, dati pubblicati e revisione invariati. Solo una ricevuta valida corrente conferma e installa i dati una volta; dopo conferma il pulsante resta disabilitato e il testo non dichiara che nessun altro abbia scritto successivamente sul server.

Il focus di chi attiva Verifica passa prima al titolo stabile della card; dopo un altro esito incerto può tornare al pulsante solo se l'utente non l'ha spostato. Dopo conferma resta sul titolo. Un utente che interagisce con un altro campo non viene spostato. La proposta congelata del replay e nuovi valori eventualmente digitati nei campi restano distinti; questi ultimi non vengono persi.

La guardia globale consente esclusivamente la card di recupero, Indietro e i campi orari del tentativo incerto; la navigazione Tab resta libera nel pannello quando la card è visibile, per non intrappolare il focus sul titolo. I campi possono conservare una nuova bozza, ma non cambiano il payload congelato del replay. La guardia non apre saveEdit, eliminazioni, Inserimento, Tipologie o altre mutazioni. canWrite e blocchi di persistenza cloud legacy restano invariati.

### Indietro, cambio turno e uscita

- Indietro verso Preparazione conserva handle/proposta; la card esterna resta disponibile per verificare senza ricreare il tentativo.
- Cambiare turno mentre l'esito è incerto mostra un avviso e non migra la proposta. Il date field torna al turno originario se necessario; nessuna conferma generica di scarto può reinterpretare l'operazione.
- Uscita dal pannello/cambio calendario/logout o accesso ad altro account passano per una conferma specifica: i dati potrebbero essere già salvati; abbandonare la memoria non annulla la richiesta. Annulla/Esc conservano il tentativo. Confermare abbandona esplicitamente l'handle del custode e attiva una barriera del controller: prepare/save/replay richiedono ricarica, nessun invio sostitutivo.
- Il reset rifiutato dal controller è ora rispettato nella navigazione dei pannelli. Non si aggiunge una seconda conferma generica per la stessa proposta incerta; eventuali bozze di altri editor mantengono le proprie guardie.
- Durante una verifica in corso non si consente l'uscita ordinaria che potrebbe perdere il contesto. Un'invalidazione urgente/scadenza resta possibile: nessuna risposta tardiva aggiorna lo stato, e il messaggio di sessione scaduta avverte del possibile commit.
- Il refresh automatico viene sospeso mentre esiste l'esito incerto, per non distruggere la generazione necessaria al replay. Alla scadenza si applica il limite del contesto: non si riutilizza una sessione scaduta né si rinnova/invia automaticamente il tentativo.

### Ricarica e chiusura pagina

La card offre «Ricarica pagina e rileggi i dati», azione esplicita. Prima di perdere un handle ancora recuperabile presenta la stessa conferma; soltanto dopo consenso richiama location.reload. Non chiama una RPC di salvataggio e non cancella IndexedDB. Dopo la ricarica l'app riparte in locale come prima: per rileggere il cloud occorre accedere e riaprire il calendario esistente, attraverso il catalogo/snapshot verificati. La UI cloud resta in sola lettura; non si considera riuscito o annullato il tentativo precedente sulla base di una revisione.

beforeunload chiede al browser il normale avviso nativo quando l'esito è incerto o l'invio è pendente; non consuma l'handle se l'uscita viene annullata. Il browser decide se mostrare l'avviso e con quale testo: non è garantito, in particolare su mobile/chiusura del processo. pagehide non persistito invalida la pubblicazione e abbandona la memoria; non viene usato come prova di rollback. Il percorso bfcache persistito conserva invece il custode e ricontrolla lo stato alla ripresa; non si usa visibilitychange per scartare il tentativo. Questi comportamenti richiedono ancora prova reale.

Dopo un reload/nuova pagina non c'è una ricevuta o un handle persistente recuperabile: nessuna nuova persistenza di payload, token o marker viene introdotta. L'avviso specifico era nella pagina precedente; la nuova pagina non può diagnosticare automaticamente il vecchio esito. Percorso sicuro: nuovo accesso/lettura del calendario prima di ulteriori modifiche; recupero persistente dell'operazione e riallineamento guidato restano fasi separate.

### Verifiche predisposte e distribuzione

Sette nuovi casi v72 in manual-types.test.mjs coprono pulsante/replay identico, conferma singola, nuova incertezza e focus, doppio clic e risposta trattenuta, uscita annullata/confermata, ricarica esplicita, Indietro/beforeunload/bfcache/pagehide con risposta tardiva e guardie globali. Il caso cambio turno v71 è aggiornato all'avviso ora visibile. Si usano adattatore/router effettivi con trasporto e DOM controllati: non è un nuovo collaudo Data API né una prova browser/screen reader. I test IndexedDB precedenti restano nella verifica mirata.

Cache **turni-gloria-v72**, stesse **57 risorse**, per HTML/controller/bootstrap modificati. Strategia cache/attivazione differita invariate; nessuna modifica a SQL, IndexedDB, recupero password o altri editor. Nessun parametro motion nuovo.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-edit-proposal.test.mjs tests/calendar-permissions.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/persistence-router-save.test.mjs tests/persistence-contract.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito dall'assistente. Nessun commit/push. Restano da verificare i nuovi casi e, su dispositivo, live announcements, focus nativo, uscita/reload/bfcache, PWA e resa mobile. Prima di abilitare Salva cloud occorre ancora il percorso di conflitto/riallineamento e la validazione del flusso verticale completo.

### 43.1 Correzione v73: EventTarget opzionale

L'utente ha riportato 87 errori con la stessa eccezione: `pageTarget?.addEventListener is not a function`, durante l'inizializzazione nei test calendar-selector. Causa: optional chaining verificava l'esistenza di pageTarget, ma non che il metodo addEventListener fosse disponibile; il window controllato di quei test non lo implementa.

Il controller ora registra beforeunload/pagehide/pageshow soltanto quando addEventListener è una funzione. Nessun handler viene rimosso nei browser con EventTarget disponibile; negli host privi di quell'API restano stato, avviso e ricarica/replay espliciti, senza promettere un avviso nativo di chiusura. Non si aggiungono metodi finti ai test per nascondere il requisito e non si cambia il contratto del salvataggio.

Aggiunto un caso v73 in manual-types.test.mjs con metodo assente e non chiamabile: inizializzazione, Salva cloud bloccato, esito incerto e replay identico. Il precedente test v72 con EventTarget controllato conserva la copertura degli handler quando disponibili. Cache v73, stesse 57 risorse; test SW aggiornato. Nessun test o controllo sintattico/build/browser/server eseguito dall'assistente, nessun comando remoto, commit o push. Correzione ancora da verificare dall'utente, anche con calendar-selector e suite completa.

## 44. Modifica: riallineamento guidato del conflitto certo (v74, da verificare)

### Stato e ambito

Branch `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d` confermati; modifiche locali conservate. L'utente riferisce **215 test mirati e 1153 complessivi superati** per Verifica esito/v73. Non sono risultati della nuova implementazione.

Letti AGENTS, piano, Design System, specifica motion, controller/custode, snapshot reader, gestione locale dei conflitti e guardie esistenti. Un solo flusso di riallineamento dopo `revision-conflict` certo: **Salva cloud resta disabilitato**, e non viene introdotto alcun secondo salvataggio automatico. Gli altri editor, IndexedDB, SQL e permessi rimangono invariati.

### Contratto: lettura, confronto, conferma

Il custode espone readConflict / confirmConflict / cancelConflict. Sono ammessi solo con tentativo custodito in status:conflict, stessa attivazione, utente/calendario/generazione e snapshot base locale invariati. In status:uncertain non avviene alcuna lettura di riallineamento, né sostituzione del tentativo: rimane il solo replay originale.

readConflict usa boundary.persistence.loadCalendarState sullo stesso ID, quindi il normale reader verificato con JWT ordinario e RPC read_calendar_snapshot. Non modifica stato, revisione, campi o proposta. Valida identità e revisione coerente/avanzata della risposta; una revoca/null, errore di rete o risposta obsoleta non prepara un'operazione. Le letture concorrenti dello stesso confronto condividono la Promise. La risposta privata è copiata, e il token di confronto non è ricostruibile da una copia dei suoi campi.

Il controller mostra «Riallinea proposta» soltanto sul conflitto certo. Il dialogo esistente confronta turno originale, turno corrente sul server e proposta custodita, con sigla/descrizione e intervallo pertinenti. Distingue:

- turno modificato da un'altra sessione;
- turno invariato, ma revisione avanzata per altre modifiche al calendario;
- turno eliminato, spostato, ambiguo o con modalità cambiata: proposta conservata, nessuna ricreazione/spostamento automatico e nessuna conferma applicabile;
- tipologia/intervallo/sovrapposizioni non più compatibili: nessuna nuova operazione preparata.

Annulla o Esc invalidano solo il confronto, lasciando proposta, vecchia operazione rifiutata, campi e base applicativa invariati. Nessun reload o retry implicito.

Confermare produce un **nuovo handle e un nuovo operationId** contro la revisione appena letta. Riusa la stessa validazione della proposta: stesso ID/data/kind del turno, posizione presa dallo snapshot remoto, tipologie e altre giornate aggiornate preservate. L'ID rifiutato non viene riutilizzato con payload nuovo. Il controller installa come base soltanto i dati effettivamente letti dal server e la relativa revisione, non la proposta: questa resta separata e non salvata. È una lettura accettata esplicitamente, non una conferma di scrittura. La UI dice «proposta riallineata, ma non salvata» e mantiene Salva cloud disabled.

Il nuovo tentativo è soltanto prepared. Non può essere replay prima di un primo invio, e non viene inviato dal dialogo. Un futuro comando di salvataggio richiederà un incarico dedicato. Se il server cambia nuovamente dopo la lettura, l'eventuale invio esplicito dovrà confrontare la revisione e potrà ricevere un altro conflitto; il confronto non riserva/locka il calendario per l'interazione UI.

### Guardie, campi e accessibilità

Il controller deduplica il percorso completo di lettura/dialogo, blocca preparazione/invio concorrenti e ricontrolla contesto e turno anche dopo la risposta e dopo la conferma del dialogo. Account/calendario/turno diversi, invalidazione o base mutata non possono pubblicare lo snapshot o preparare un ID tardivo. Non si installano risposte del vecchio account nel nuovo. Il ruolo e le policy server rimangono autorevoli.

I campi dell'utente non vengono sostituiti dai valori remoti: il riepilogo del turno attuale e il riferimento dei valori già letti vengono aggiornati solo dopo conferma; anche eventuali nuovi valori digitati dopo il tentativo rifiutato restano distinti dalla proposta congelata. getProposal continua a restituire copie. Il reset generico conserva le guardie già previste per proposte pendenti; l'uscita dall'incertezza e il limite dopo reload del §43 restano invariati.

La card di stato resta fuori dalle copie motion. La stessa live region comunica lettura/confronto, errore recuperabile e proposta riallineata non salvata. Il pulsante di riallineamento è nascosto nell'incertezza; Verifica esito non può essere usato per costruire un payload nuovo. Focus sul titolo stabile prima di disabilitare il pulsante, restituzione condizionata dopo annullamento, nessuno spostamento arbitrario se l'utente ha interagito altrove. Confronto e conferma riusano il dialogo W-D approvato; nessun nuovo effetto o parametro e nessuna dipendenza dal movimento ridotto.

### Test scritti e distribuzione

Sei nuovi test in cloud-edit-proposal.test.mjs: nuova revisione/nuovo ID senza invio, copie protette, turno eliminato/spostato/ambiguo/modalità cambiata, revisione avanzata per altri turni, annullamento, separazione dall'incertezza, deduplica, revoca/risposta obsoleta/base mutata e risposte tardive di altro account/calendario.

Sette nuovi casi in manual-types.test.mjs: confronto del turno modificato e conferma senza salvataggio, annullamento e focus, eliminazione remota, doppio clic e turno invariato, sola verifica nell'incertezza, cambio account/calendario durante dialogo e cambio turno durante lettura. I trasporti e le letture snapshot dei nuovi casi sono controllati; non sono prove Data API, screen reader o browser reali. I test IndexedDB e readonly precedenti restano nella verifica mirata.

Cache **turni-gloria-v74**, stesse **57 risorse**, per HTML/controller/custode modificati. Nessuna modifica alla strategia cache, all'attivazione differita, al callback di recupero o alle migrazioni.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-edit-proposal.test.mjs tests/calendar-permissions.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/persistence-router-save.test.mjs tests/persistence-contract.test.mjs tests/calendar-selector.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito dall'assistente. Nessun commit/push. Restano da verificare i test nuovi, focus/annunci reali, resa mobile/PWA e l'intero flusso verticale prima di una futura abilitazione di Salva cloud.

### 44.1 Correzione del test pendente nel secondo confronto

L'utente riferisce cancellazione di manual-types.test.mjs per Promise ancora pendente dopo circa 217 secondi. Il caso individuato dalla lettura del codice è `v74: cancelling comparison preserves draft, focus, old revision and old operation`: dopo la prima chiusura apre un secondo confronto con lo stesso titolo e invia Esc.

Il helper waitForDialogTitle controllava solo il testo, che rimane nel DOM dopo close. Nel secondo passaggio poteva quindi risolversi prima che la lettura asincrona aprisse il nuovo dialogo: Esc arrivava senza richiesta attiva e non chiudeva il dialogo successivo. Il test attendeva poi la Promise di realign senza più un'azione che potesse risolverla. L'ultima riga di un altro file mostrata dal runner non identifica necessariamente il test pendente.

Corretto soltanto il test: waitForDialogTitle richiede ora dialog.open e titolo corrispondente. Nessun aumento del numero di tentativi o timeout e nessuna asserzione rimossa. Aggiunto un caso del helper per titolo residuo chiuso e titolo errato aperto; rafforzato il caso ripetuto con verifica del dialogo aperto prima di Esc. Codice applicativo e cache v74 invariati. Nessun test o controllo sintattico/build/server/browser eseguito dall'assistente, nessun comando remoto, commit o push.

Prima verifica a cura dell'utente: `node --test tests/manual-types.test.mjs`, poi `node --test`. La correzione resta da verificare mediante il resoconto dell'utente.

## 45. Audit verticale di Modifica cloud e guardie v75 — abilitazione bloccata

### Stato e perimetro

Branch `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d` confermati; modifiche locali conservate. L'utente riferisce **400 test mirati e 1167 complessivi superati** per la v74, inclusa la correzione del helper di attesa dialoghi. Non sono risultati dell'audit v75 o di esecuzioni dell'assistente.

Letti AGENTS, piano, Design System, specifica motion, permessi, apertura del dettaglio/calendario, bootstrap provider/persistence, controller Modifica, custode, router, gestione dei conflitti, lifecycle e guardie d'uscita. Audit statico e test di integrazione scritti, senza eseguirli. Nessun nuovo accesso remoto.

### Percorso esaminato

| Passaggio | Riscontro nel codice | Stato dopo l'intervento |
| --- | --- | --- |
| Apertura dal calendario | calendar.js nasconde le azioni con canWrite:false; app.js blocca openShiftFromCalendar e accesso ai pannelli editor cloud | Restano bloccati: non si allarga canWrite per abilitare tutte le mutazioni |
| Preparazione | Controller costruisce il candidato del turno esistente; custode controlla ID/data/kind, tipi/intervalli/sovrapposizioni; router richiede owner/editor, calendario selezionato e identità dell'adattatore | API tecnica disponibile e testata per integrazione; viewer non prepara |
| Invio | Handle/payload/revisione congelati; deduplica controller/router/adattatore; JWT del provider verificato | Aggiunta guardia fra campi correnti e proposta ancora non inviata |
| Conferma | Ricevuta esatta e contesto validi, base non cambiata; custode installa una volta e controller aggiorna il riferimento dei campi già salvati | Conservato; nessun successo dedotto dalla semplice lettura |
| Conflitto certo | Lettura/confronto/annullamento; nuova base e nuovo ID solo dopo conferma; nessuna seconda scrittura automatica | Conservato, con nuova protezione per campi diversi dal payload riallineato |
| Esito incerto | Nuova prepare bloccata; solo replay originale; nuovi valori digitati restano separati | Conservato; la guardia dei campi NON modifica o sostituisce un replay incerto |
| Uscita | Incertezza aveva una conferma dedicata; altre proposte cloud potevano essere cancellate dal lifecycle senza quella protezione | Corretta la custodia di proposte preparate/rifiutate e bozze successive a conferma |

Le verifiche SQL/Data API comunicate in precedenza restano relative a backend/adattatore. Questo audit non le ripete e non certifica l'intero percorso UI su dispositivo.

### Problema concreto 1: proposta preparata diversa dai campi

Dopo prepare, e in particolare dopo riallineamento, il payload è intenzionalmente immutabile. I campi possono però contenere valori successivi. Il controller prima poteva inviare la proposta congelata al primo save pur mostrando valori diversi; il vecchio caso v71 dimostrava proprio tale comportamento. Non è un contratto sufficiente per abilitare un normale pulsante «Salva modifica».

Ora il primo invio di una proposta in status:prepared richiede stessa data/ID/tipologia/modalità e stessi orari visibili. In caso contrario restituisce edit-proposal-changed, conserva entrambe le rappresentazioni, non invia RPC, non cambia revisione e non crea un ID sostitutivo. Il live status spiega che serve ripristinare o rivedere la proposta. restoreProposal esplicito, già presente nell'API tecnica, consente di ripristinare i valori custoditi e inviare poi lo stesso ID.

Questo controllo non viene applicato al replay dell'incertezza: tale replay DEVE verificare il payload originale anche se l'utente ha digitato altro. La conferma installa il tentativo originale una sola volta e mantiene i nuovi campi come bozza non salvata; non genera una seconda operazione.

**Blocco residuo preciso:** restoreProposal non ha un comando UI; manca la scelta accessibile fra ripristinare la proposta preparata e rivedere i campi come nuova proposta, con invalidazione esplicita solo di un tentativo sicuramente non inviato e relativa gestione del focus. Nel conflitto certo c'è il confronto, ma dopo la conferma di riallineamento si può ancora arrivare a questa divergenza. Non è stato aggiunto un salvataggio implicito né una riscrittura del payload per nascondere il problema.

### Problema concreto 2: uscita dalle altre bozze cloud

confirmExit proteggeva solo status:uncertain. Logout/cambio account, invece, chiamano questa API prima del clear del lifecycle: una proposta preparata o rifiutata, o nuovi campi dopo un successo già confermato, potevano quindi essere cancellati senza consenso. Nella navigazione ordinaria il reset poteva essere rifiutato dopo una conferma generica, senza una pulizia esplicita del custode.

Aggiunta needsExitConfirmation per le sole bozze cloud correnti. Per proposte non inviate/rifiutate e nuovi valori non salvati, il controller mostra «Scartare la proposta cloud?»: annullamento conserva proposta e campi; conferma scarta solo la memoria dopo consenso. Non promette rollback di un risultato già confermato. L'esito incerto mantiene il proprio avviso sul possibile commit e la barriera di ricarica; non viene trattato come semplice bozza.

Le stesse guardie sono usate da navigazione dei pannelli, cambio calendario e dal confirmExit già collegato ad accesso/logout. Non si aggiungono doppie conferme per la medesima bozza. Durante la conferma non si possono avviare altre prepare/save/replay o riallineamenti dal controller. Il refresh in background viene rinviato anche per una normale bozza cloud, per non cancellarla silenziosamente cambiando generazione.

beforeunload avverte anche per una proposta cloud non ancora inviata; non consuma l'handle se l'utente rimane. pagehide non persistito invalida le proposte note senza RPC; bfcache conserva il contesto come prima. L'avviso del browser non è garantito. Scadenza urgente, chiusura del processo e reload restano limiti del contratto in memoria: non viene introdotta persistenza più ampia. Le bozze locali mantengono le proprie conferme e il percorso IndexedDB precedente.

### Decisione di audit: Salva cloud NON abilitato

Non sono stati allargati application-context.canWrite, calendar-permissions o la guardia globale per aprire i comandi cloud. Salva modifica resta disabled per owner/editor/viewer in cloud; Inserimento, Tipologie, eliminazioni, creazione/rinomina/import e altri comandi cloud restano bloccati. Gli owner/editor possono usare l'API tecnica del solo controller, come nei test; il lettore viene rifiutato da custode/router. Nessuna nuova UI di primo invio viene dichiarata completa.

Prima dell'abilitazione serve chiudere il percorso di scelta fra campi e proposta preparata divergenti. Poi l'attivazione dovrà essere specifica per la modifica di un ID esistente (azione Modifica nel dettaglio, ingresso al pannello, listener Salva e completamento), senza usare canWrite come permesso globale. La revisione applicativa può avanzare su ricevuta confermata o accettazione esplicita di una nuova base letta; mai su risposta incerta. Un eventuale nuovo conflitto dopo la lettura rimane possibile e non autorizza retry automatici.

### Test scritti e rischi residui

Sei nuovi casi v75 audit in manual-types.test.mjs attraversano controller/custode/router/adattatore con trasporto controllato: apertura esistente per ruoli, successo tecnico, uscita da proposte preparate/conflittuali con annullamento e conferma, nuovi valori dopo rebase, nessun ID sostitutivo nell'incertezza, replay originale con nuova bozza, native page guard e collegamento delle guardie Auth/navigazione. Il vecchio caso dei campi modificati dopo prepare è rafforzato: prima nessun invio, poi ripristino esplicito e stesso ID. Non vengono rimosse asserzioni di dati/revisione/idempotenza. Le regressioni IndexedDB esistenti restano nella verifica mirata.

Rischi ancora aperti: proposta solo in memoria, perdita dopo scadenza urgente/logout/reload espliciti, warning nativo non garantito su mobile, focus/annunci reali e distribuzione PWA da verificare. Nessuna prova del nuovo comportamento con JWT o dispositivi reali eseguita dall'assistente. Nessun nuovo requisito SQL o schema introdotto.

Cache **turni-gloria-v75**, stesse **57 risorse**, per controller/bootstrap modificati; strategia rete-prima/offline e attivazione differita invariate.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-edit-proposal.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/persistence-router-save.test.mjs tests/calendar-permissions.test.mjs tests/persistence-contract.test.mjs tests/calendar-selector.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito dall'assistente. Nessun commit/push. Attendere esiti e approvazione del percorso mancante prima di rendere utilizzabile Salva cloud.

## 46. Modifica: scelta fra proposta preparata e campi divergenti (v76, da verificare)

### Stato e ambito

Branch `5.-feature/sviluppo-cloud`, HEAD `a21990f703228830f5c0bbd5c9f61328f5dc491d` confermati; modifiche locali conservate. La v75 ha superato **406 test mirati e 1173 complessivi** secondo il resoconto dell'utente. Non sono risultati di questa implementazione.

Letti AGENTS, piano §45, Design System, specifica motion, controller e custode. Un solo intervento: scelta UI esplicita nella card di Modifica quando un tentativo è preparato ma i campi non corrispondono al payload custodito. **Salva cloud resta disabilitato**; non viene aperto il primo invio dai pulsanti dell'app né modificato alcun altro editor.

### Rappresentazione e azioni

La card mostra due riepiloghi testuali distinti: «Valori del tentativo preparato» e «Modifiche successive nei campi», con tipologia e intervallo. Il secondo esplicita che quei valori non fanno parte del tentativo già preparato. La vista compare solo in status:prepared con divergenza; non appare durante invio, conflitto o esito incerto. Le descrizioni sono textContent e vengono svuotate appena il contesto/proposta non è più corrente, senza lasciare dati del vecchio utente nel confronto.

- **Ripristina proposta preparata:** dialogo con entrambe le versioni, spiegazione dello scarto dei valori successivi e conferma esplicita. Solo dopo conferma i campi vengono sostituiti dai valori custoditi. ID, payload, revisione attesa e snapshot pubblicato restano invariati. Nessun invio.
- **Rivedi con i valori dei campi:** dialogo con confronto e conferma «Usa i valori dei campi». I campi restano immutati; il custode può sostituire soltanto un tentativo sicuramente mai inviato con una nuova proposta preparata e un nuovo ID, contro la stessa base/revisione. Nessun salvataggio viene inviato. In caso di validazione/ID non disponibile il vecchio tentativo rimane custodito, senza perdere i nuovi campi.
- **Annulla/Esc:** nessun cambiamento a campi, proposta, ID, revisione o dati. Nessuna preparazione o scrittura automatica.

Le modifiche ai campi orari e alla tipologia di un tentativo ancora prepared aggiornano il confronto senza mutare il payload. Per i soli controlli di bozza pertinenti la guardia globale consente l'interazione; Save, eliminazioni, altri pannelli/mutazioni e permessi backend restano invariati. Il movimento di selezione e gli stati accessibili dei pulsanti usano il comportamento già esistente.

### Contratto del custode

Nuovo revisePrepared(entry), privo di rete: richiede status:prepared, sent:false, nessun invio/lettura concorrente e base/contesto ancora correnti. Riusa la validazione già prevista per ID/data/kind, tipologie, intervalli e sovrapposizioni; prepara il nuovo handle tramite il router e sostituisce il precedente solo dopo successo. Invalida i vecchi token di confronto e non espone l'handle precedente. Nessuna modifica di state.shifts, shiftTypes o calendarRevision. Nessun riuso di operationId con payload differente.

Il guardiano del primo invio del §45 resta attivo: se i campi differiscono, save non invia nulla. La scelta UI serve proprio a risolvere esplicitamente quella divergenza, non ad aggirare la guardia. Un eventuale salvataggio futuro rimane un'altra azione esplicita e richiederà abilitazione separata.

### Incertezza, contesto e risposte tardive

In status:uncertain/saving le due scelte sono nascoste/rifiutate anche per eventi sintetici e API tecniche. revisePrepared rifiuta ogni tentativo già inviato; anche restoreProposal tecnico non sovrascrive i campi durante l'incertezza. «Verifica esito» continua a usare soltanto ID/body originali. Se conferma il tentativo originale mentre nei campi esistono modifiche successive, quelle modifiche restano una bozza distinta e non vengono inviate automaticamente.

Il controller deduplica il dialogo di scelta e impedisce prepare/save/replay/riallineamento/uscita concorrenti. Cattura contesto, turno, operazione e impronta dei campi prima del dialogo; dopo la risposta ricontrolla tutto. Cambio account/calendario/generazione, reset o valori cambiati durante il confronto rendono la risposta obsoleta: niente ripristino tardivo, nuovo ID o pubblicazione. Le guardie d'uscita, beforeunload/pagehide e il limite dopo reload del §45 sono conservati.

### Focus, annunci e motion

Un'unica live region annuncia la divergenza per categoria, occupato, errori recuperabili e risultato della scelta. I riepiloghi dettagliati non sono altre live region e non vengono letti nuovamente per ogni carattere digitato. Il pulsante di origine porta il focus al titolo stabile prima di essere disabilitato; dopo annullamento/errori il ritorno avviene solo se l'utente non ha spostato il focus. Dopo successo la scelta scompare ma la card mantiene il messaggio e il titolo come riferimento stabile. I campi non vengono sovrascritti prima della conferma.

Dialoghi con profilo W-D già approvato; supporting text e disclosure statici, nessuna nuova animazione/curva/durata. Nuovi controlli nella card fuori dalle copie motion; movimento ridotto e renderer locali conservati. La resa e l'accessibilità native restano da verificare sul browser/dispositivo.

### Test scritti e distribuzione

Due nuovi test del custode coprono sostituzione atomica di un tentativo non inviato, validazione fallita senza perdita, nessun invio automatico, ID diverso solo dopo scelta e rifiuto nell'incertezza/conflitto con replay originale invariato.

Otto nuovi casi del controller attraversano custode/router/adattatore con trasporto controllato: riepiloghi distinti, annullamento/Esc, ripristino e focus, revisione esplicita e doppio clic, valori invalidi, tentativo incerto, cambi account/calendario e risposte tardive, campi cambiati durante dialogo, scelta tipologia e nuova preparazione dopo riallineamento. Nessuna esecuzione dell'assistente, prova Data API nuova o certificazione con screen reader/PWA.

Cache **turni-gloria-v76**, stesse **57 risorse**, per HTML/controller/custode/guardia modificati. Nessuna modifica a strategia SW, SQL, IndexedDB, recupero password o dipendenze. Non è stato attivato il flusso di salvataggio cloud dalla UI.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-edit-proposal.test.mjs tests/persistence-router-save.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/calendar-permissions.test.mjs tests/persistence-contract.test.mjs tests/calendar-selector.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito dall'assistente. Nessun commit/push. Attendere esiti prima di un incarico distinto di audit/abilitazione del solo flusso Modifica cloud.

## 47. v77 — Salva cloud nel solo flusso Modifica turno

### Stato e perimetro

L'utente comunica per la v76 **416 test mirati e 1183 complessivi superati**. Questi esiti riguardano la revisione precedente, non certificano la v77. In questo intervento i test sono stati scritti, **non eseguiti**; nessun controllo sintattico, build, server, browser o comando remoto avviato.

**Salva cloud è ora collegato e abilitabile** esclusivamente in Modifica di un turno esistente: contesto Supabase corrente, calendario selezionato con revisione valida, ruolo owner/editor, ID univoco nella data caricata, modalità invariata e campi modificati o proposta preparata identica ai campi. La capacità `canEditExistingShifts` resta distinta da `canWrite`, che rimane falso per il cloud. Il dettaglio del calendario offre Modifica, non Aggiungi. Eliminazione resta nascosta e bloccata; Inserimento, Tipologie, backup/import e altri comandi cloud conservano le guardie. La persistenza legacy cloud resta in sola lettura; nessuna modifica a SQL, IndexedDB, recupero password o dipendenze.

### Contratto effettivo

- Il pulsante passa dal custode, dal router esplicito e dal writer del bootstrap già presenti; non esiste un salvataggio alternativo diretto dalla UI. L'operazione condivisa impedisce navigazioni concorrenti, e il task UI viene registrato prima di preparare il payload: doppio clic non alloca un secondo ID.
- La proposta è costruita dai campi visibili, con validazione di tipologia/intervallo/conflitti già presente. Una proposta preparata divergente richiede le scelte esplicite della v76; Salva non può inviarla di nascosto. Un errore di validazione conserva i campi e annuncia che nulla è stato inviato.
- Nessun aggiornamento ottimistico: dati e revisione sono installati dal custode una sola volta dopo ricevuta confermata nel contesto corrente. Il completamento riusa la Shared Axis X dell'editor già approvata; focus al comando di ritorno se la sezione è ancora attiva. Nuovi valori comparsi nei campi durante l'attesa restano una bozza visibile, senza completamento che li nasconda.
- Conflitto certo: Salva bloccato, lettura e confronto espliciti tramite Riallinea proposta. La conferma aggiorna la base e prepara un nuovo ID contro la revisione letta, senza invio. Occorre poi premere Salva; eventuale divergenza dei campi richiede ancora la scelta esplicita.
- Esito incerto: Salva bloccato; solo Verifica esito ripete lo stesso ID e identico payload. Nessuna nuova operazione automatica. Ricevuta confermata aggiorna lo stato una sola volta; una risposta tardiva dopo logout, cambio account, calendario o generazione non viene pubblicata.
- Gli errori certi non mostrano completamento: proposta conservata e percorso di ricarica/rilettura. La revoca è comunque verificata dal server; il ruolo mostrato dal client non sostituisce l'autorizzazione RPC.
- Uscita con bozza richiede conferma; durante invio/replay l'uscita applicativa è bloccata. Con esito incerto viene esplicitato il possibile commit remoto: uscire non annulla la richiesta. L'handle è solo in memoria; dopo chiusura/reload occorre autenticarsi e rileggere il calendario prima di modificare ancora. Nessuna promessa di recupero della proposta dopo reload.

### Copertura predisposta e limiti

Nuovi casi in `tests/manual-types.test.mjs` attraversano pulsante, controller, custode, router e adattatore con trasporto controllato: owner/editor, lettore, target eliminato, successo/focus/completamento, doppio clic, nuovi campi durante l'attesa, incertezza/replay invariato, conflitto/riallineamento con nuovo ID, rifiuto server, cambio account/calendario, divergenza/annullamento dell'uscita e regressione del salvataggio locale. Test permessi per la capacità limitata e revisione valida. Le prove precedenti su uscita/logout/pagehide e guardie degli altri editor restano pertinenti; non sono state rieseguite dall'assistente.

Cache **turni-gloria-v77**, stesse **57 risorse**, strategia network-first e attivazione differita invariate. Nessuna nuova migrazione o prova Data API in questo intervento. Restano da verificare browser, focus nativo, tastiera, screen reader, smartphone/PWA, rete reale e concorrenza reale. I test controllati non certificano questi comportamenti sui dispositivi.

### Procedura manuale su turni-dev con soli dati sintetici

Non eseguire sul progetto di produzione. Pubblicare prima la revisione nel client cloud di sviluppo con il normale percorso approvato dall'utente (non effettuato qui), senza Bypass for network; controllare la v77. Servono account sintetici già esistenti: owner, editor e viewer, non account personali. Non condividere JWT, intestazioni Authorization o password.

Poiché la UI non crea ancora calendari/turni cloud, predisporre **una sola fixture** nel SQL Editor di `turni-dev` (`duksuhxqrdbzqojnbjku`). Il ruolo amministrativo serve esclusivamente a predisporre/rimuovere la fixture, mai a provare i permessi. Sostituire i tre UUID segnaposto con ID Auth degli account sintetici; non usare un calendario reale. L'INSERT, senza upsert, deve fallire se l'ID è già presente: in quel caso fermarsi e non toccare la riga esistente.

```sql
begin;
insert into public.calendars (id, owner_id, name)
values ('77777777-7777-4777-8777-777777770077', '<OWNER_AUTH_UUID>'::uuid, 'Collaudo sintetico v77');
insert into public.calendar_members (calendar_id, user_id, role) values
('77777777-7777-4777-8777-777777770077', '<EDITOR_AUTH_UUID>'::uuid, 'editor'),
('77777777-7777-4777-8777-777777770077', '<VIEWER_AUTH_UUID>'::uuid, 'viewer');
insert into public.shift_types (calendar_id, id, code, description, color, "position") values
('77777777-7777-4777-8777-777777770077', 'v77-type', 'S77', 'Turno sintetico', '#6750a4', 0);
insert into public.shifts (calendar_id, id, day, kind, type_id, start_time, end_time, end_day, "position") values
('77777777-7777-4777-8777-777777770077', 'v77-shift', '2026-12-01', 'timed', 'v77-type', '08:00', '12:00', '2026-12-01', 0);
commit;
```

1. Accedere come owner dal client di sviluppo, scegliere il calendario sintetico, raggiungere dicembre 2026 e aprire il giorno 1. Atteso: Modifica disponibile, nessuna aggiunta/eliminazione cloud utilizzabile. Aprire il turno e cambiare inizio da 08:00 a 09:00: Salva diventa disponibile. Salvare (anche doppio clic): una sola revisione aggiunta, completamento soltanto dopo conferma. Tornare e ricaricare il calendario: 09:00–12:00 persistito.
2. Ripetere come editor, modificando inizio a 10:00; come viewer verificare lettura senza comando Modifica/Salva utilizzabile. Inserimento, Tipologie, eliminazioni e altri comandi restano bloccati per tutti i ruoli cloud. Verificare anche che il provider locale continui a salvare normalmente, usando soltanto dati locali di prova.
3. Per il conflitto aprire lo stesso turno in due contesti owner/editor. Salvare il primo; salvare poi la proposta del secondo caricata prima. Atteso: conflitto senza perdita dei campi, Salva bloccato. Riallinea mostra turno originale, aggiornato e proposta. Annulla conserva la proposta; conferma legge/prepara ma non salva. Se i campi divergono, usare la scelta esplicita; un nuovo Salva usa la revisione aggiornata.
4. Per l'incertezza preferire prima i test controllati: in browser un'interruzione di rete non prova se il commit sia avvenuto. Se si verifica un esito incerto reale, controllare che resti solo Verifica esito; al ripristino rete il replay deve confermare o mantenere l'incertezza, senza generare un nuovo tentativo. Uscire deve avvertire del possibile commit; dopo reload rileggere il calendario prima di riprovare. Non inviare log di rete con credenziali.
5. Verificare annullamento delle conferme, cambio turno/calendario, logout, focus, annunci, tastiera mobile, scroll, movimento ridotto e ritorno al calendario. Le risposte tardive non devono cambiare il nuovo contesto. Queste prove sono ancora aperte.
6. Terminato il collaudo, rimuovere soltanto la fixture sintetica e le sue ricevute. Controllare l'ID/nome/proprietario prima di eseguire; nessun dato applicativo personale coinvolto.

```sql
begin;
do $$ begin
  if exists (select 1 from public.calendars where id = '77777777-7777-4777-8777-777777770077'
    and (name <> 'Collaudo sintetico v77' or owner_id <> '<OWNER_AUTH_UUID>'::uuid)) then
    raise exception 'Fixture non riconosciuta: nessuna rimozione';
  end if;
end $$;
delete from public.operation_receipts where calendar_id = '77777777-7777-4777-8777-777777770077';
delete from public.shifts where calendar_id = '77777777-7777-4777-8777-777777770077';
delete from public.shift_types where calendar_id = '77777777-7777-4777-8777-777777770077';
delete from public.calendars where id = '77777777-7777-4777-8777-777777770077';
commit;
select (select count(*) from public.calendars where id = '77777777-7777-4777-8777-777777770077') as calendars,
       (select count(*) from public.calendar_members where calendar_id = '77777777-7777-4777-8777-777777770077') as members,
       (select count(*) from public.shift_types where calendar_id = '77777777-7777-4777-8777-777777770077') as types,
       (select count(*) from public.shifts where calendar_id = '77777777-7777-4777-8777-777777770077') as shifts,
       (select count(*) from public.operation_receipts where calendar_id = '77777777-7777-4777-8777-777777770077') as receipts;
```

Atteso: tutti i conteggi zero. Nessuna fixture è stata creata né rimossa dall'assistente.

### Comandi a cura dell'utente

```powershell
node --test tests/manual-types.test.mjs tests/cloud-edit-proposal.test.mjs tests/persistence-router-save.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/calendar-permissions.test.mjs tests/persistence-contract.test.mjs tests/calendar-selector.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

## 48. v78 — Selezione cloud effettiva e analisi della sessione al reload

### Segnalazione e causa concreta di Modifica

L'utente riferisce che sulla v77 pubblicata vede il turno sintetico come proprietario ma non riesce ad aprire Modifica. La v77 aveva superato, secondo il suo resoconto, **430 test mirati e 1197 complessivi**, con build riuscita (66 file, 57 precache); ciò non aveva verificato il percorso reale di pubblicazione/selezione nel bootstrap.

La causa nel codice è una selezione incompleta: `loadContextData` legge catalogo e snapshot; `publishContextData` installa `state.activeCalendarId`, ma nessun percorso applicativo chiamava `applicationContext.selectCalendar`. `useCloud` conserva per contratto `calendarId:null` e `role:null`. Di conseguenza `canEditCloudShift` fallisce, `state.canEditExistingShifts` resta falso e il dettaglio non propone Modifica; anche guardia evento e router del writer rifiuterebbero il comando. I test precedenti del writer selezionavano invece manualmente calendario e ruolo, saltando proprio il collegamento mancante. Non è un problema della fixture o della RPC 014.

### Correzione circoscritta

`selectCalendarForPublication` associa ID e ruolo del catalogo validato allo snapshot letto, prima della presentazione. `createContextTransition` accetta un hook sincrono di selezione e usa la generazione risultante per pubblicazione, controllo finale, resume e risultato. Il bootstrap collega esplicitamente l'hook: vale per accesso iniziale e refresh esplicito, senza autorizzare il generico `canWrite` cloud.

Per Apri nelle Impostazioni, `activateCloudCalendar` rilegge catalogo/ruolo e snapshot prima di selezionare e pubblicare. Un ID richiesto non più accessibile non attiva di nascosto il primo calendario del catalogo. Cambio sessione durante le attese impedisce selezione/pubblicazione; cambio calendario invalida il vecchio contesto e i suoi tentativi. Ruolo viewer resta senza Modifica e senza preparazione del writer; owner/editor ottengono solo il flusso già autorizzato. Catalogo vuoto resta senza selezione; percorso locale precedente e IndexedDB invariati. Nessuna modifica a SQL, fixture, bozze, recovery o profili motion.

### Contratto attuale della sessione: nessuna correzione nascosta

Il logout apparente dopo reload è conseguenza del contratto attuale, distinto dal difetto di Modifica:

- `cloud-auth-session.js` inizializza `session=null` e `refreshCandidate=null`; access e refresh token sono variabili private in memoria, non in Web Storage/IndexedDB/cookie.
- `application-cloud.js` configura un nuovo provider senza ripristinare credenziali; `application-context.js` parte locale e `loadInitialApplicationData` carica IndexedDB. Il bootstrap non effettua login/refresh implicito da credenziali persistenti.
- Un reload ricrea moduli e variabili, quindi perde la sessione client; non è una prova di revoca della sessione remota e non invia automaticamente logout a Supabase. Il refresh periodico funziona soltanto finché esiste il contesto in memoria.
- Il sessionStorage PKCE di recupero è un contratto separato: non è una sessione ordinaria, non va promosso o riutilizzato per conservare il login.

In questa revisione **non viene introdotta alcuna persistenza Auth**. Dopo reload occorre ancora accedere di nuovo. La fixture remota rimane intatta e ricompare dopo login e lettura.

### Proposta da approvare per la persistenza Auth

Riferimenti consultati: [Supabase — User sessions](https://supabase.com/docs/guides/auth/sessions), [OWASP — Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html). Il progetto usa un trasporto REST vanilla proprio: non eredita automaticamente il persistSession del client supabase-js. La sessione Supabase comprende token di accesso e refresh; la rotazione richiede coordinamento e non può essere trattata come una stringa statica.

**Scelta consigliata per ridurre l'esposizione delle credenziali persistenti al JavaScript:** progettare un BFF sull'origine cloud di sviluppo (Pages Functions/Worker), con cookie di sessione opaco `HttpOnly`, `Secure`, `SameSite` appropriato, senza Domain condiviso e scadenza esplicita; access/refresh Supabase restano sul server. Il BFF usa JWT ordinari dell'utente per RLS, mai privilegi amministrativi per le operazioni applicative. Proxy di Auth/Data API, record di sessione protetto, rotazione serializzata, controlli Origin/CSRF, logout/revoca e ripristino verificato diventano un incarico distinto: non basta aggiungere un cookie dal client. Tutte le risposte Auth/API devono essere no-store ed escluse da Service Worker/CDN; recovery resta autonomo e separato.

Vantaggio: nessun refresh token persistente leggibile dagli script della pagina; un cookie HttpOnly non elimina però XSS/CSRF né impedisce a codice malevolo attivo di compiere azioni nella sessione. Rischi e dipendenze: nuova componente server, archivio/sessioni e segreti gestiti fuori dal repository, concorrenza fra schede/rotazioni, indisponibilità e costi operativi da valutare. Occorre approvare durata assoluta e inattività, comportamento alla chiusura/PWA, eventuale Ricordami e logout fra istanze. Non promettere che chiudere una scheda elimini sempre una sessione ripristinabile dal browser.

**Alternativa solo statica, non implementata né presentata come equivalente in sicurezza:** opt-in esplicito alla conservazione nel browser, con limiti e reset definiti. Anche sessionStorage, pur limitando il contesto rispetto a localStorage, è accessibile agli script e non è una cassaforte per token; XSS e profili browser condivisi restano un rischio. Non raccomando di attivarla implicitamente come correzione del reload. Cifratura con chiave disponibile allo stesso JavaScript non risolve questo rischio. Mantenere la sessione solo in memoria resta l'opzione attuale finché non viene scelta una strategia.

Prima del successivo intervento occorre scegliere tra mantenere il client statico con riaccesso esplicito e introdurre il BFF. L'eventuale persistenza non deve recuperare automaticamente bozze/operazioni incerte: dopo reload rileggere il calendario e invalidare contesti obsoleti. Test futuri: ripristino valido/scaduto/revocato, rotazione concorrente, risposta persa, logout/altro account, cookie/CSRF, più schede e PWA; nessuno di questi è dichiarato eseguito qui.

### Test predisposti e distribuzione

Nuovo `tests/cloud-calendar-activation.test.mjs`: pubblicazione iniziale senza select manuale per owner/editor/viewer, capacità limitata, preparazione e conferma del custode attraverso il router, cambio calendario con ruolo aggiornato e invalidazione del vecchio tentativo, revoca/ID assente, risposta tardiva, catalogo vuoto, contesto locale e collegamento effettivo dei hook nel bootstrap. Test di transizione per generazione selezionata e fallimento prima della pubblicazione; test Auth che documenta una nuova istanza priva delle credenziali della precedente, senza ripristino o richieste implicite.

Cache **turni-gloria-v78**, stesse **57 risorse**; nessun nuovo modulo applicativo, strategia SW/attivazione differita invariata. Test scritti ma non eseguiti. Nessun server/browser, build, operazione remota, account/fixture creati o rimossi, deploy, commit o push.

Dopo esito positivo dei test, ricostruire l'artefatto per distribuire la v78; le prove reali non sono ancora concluse. Riutilizzare la fixture del §47: effettuare login, selezionare il calendario, aprire il 1 dicembre e Modifica, controllando ID/ruolo e salvataggio; ripetere cambio calendario e viewer. Non cancellare la fixture durante questa correzione. Il reload continuerà intenzionalmente a richiedere il login finché non sarà approvato un contratto di persistenza.

```powershell
node --test tests/cloud-calendar-activation.test.mjs tests/context-transition.test.mjs tests/context-publication.test.mjs tests/cloud-lifecycle-integration.test.mjs tests/cloud-auth-session.test.mjs tests/calendar-permissions.test.mjs tests/calendar-selector.test.mjs tests/manual-types.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/service-worker.test.mjs
node --test
node scripts/build-static.mjs
```

## 49. v79 — Persistenza esplicita della sessione ordinaria nel client statico

### Scelta e perimetro autorizzato

L'utente conferma sul client pubblicato che Modifica turno funziona e il dato resta salvato dopo reload. Resta distinto il problema Auth: la v78 conservava i token soltanto in memoria. Questa fase autorizza esplicitamente la persistenza della sessione, senza password, bozze o tentativi incerti. Non è stato comunicato un nuovo conteggio di test per la v78; non viene inventato alcun esito automatico.

Scelta implementata per il client attuale, che resta statico: **localStorage, esclusivamente sull'origine HTTPS esatta `https://turni-cloud-dev.pages.dev` e per il progetto `https://duksuhxqrdbzqojnbjku.supabase.co`**, con Web Locks per le operazioni Auth concorrenti. Nessuna nuova dipendenza, backend, dashboard o configurazione hosting. La proposta BFF del §48 rimane la direzione più protetta rispetto all'esposizione persistente dei token, ma non viene introdotta implicitamente: richiede un altro incarico e infrastruttura. Questa scelta client-only è un compromesso esplicito, non equivalente a cookie HttpOnly.

L'interfaccia Account spiega che l'accesso viene mantenuto sul browser/PWA e che Esci lo rimuove; la password non viene conservata. Nessuna persistenza su GitHub Pages, localhost, preview Pages o altre origini. Un browser senza Web Locks usa solo la sessione in memoria, con avviso dopo l'accesso: non viene inventato un lock basato su timeout empirici.

### Contenuto e isolamento

Nuovo `src/services/cloud-session-storage.js`, iniettato soltanto nella composizione ordinaria di `application-cloud.js`. La chiave applicativa è `turni:ordinary-auth:duksuhxqrdbzqojnbjku:v1`, con un marker `:intent` privo di credenziali per invalidare intenzioni precedenti. Il record versionato contiene esclusivamente `userId`, access token, refresh token ed `expiresAt`; la scrittura ricostruisce questi campi da valori verificati, senza serializzare lo stato dell'app. Stamp e marker servono a rilevare risposte obsolete, non sono nuove credenziali.

Esclusi password, email, codici/verifier PKCE, sessione temporanea recovery, calendari, turni, snapshot, bozze e ID/payload dei tentativi di salvataggio. Nessun token è scritto in file, URL, log o artefatto statico. Il Service Worker precachea soltanto il modulo JavaScript, non il suo contenuto runtime; Auth/API e callback mantengono le esclusioni precedenti. IndexedDB resta invariato.

La durata non è fissata arbitrariamente a un numero di giorni: l'accesso può essere ripristinato finché Supabase accetta il refresh e lo storage esiste, oppure fino a logout/cancellazione dei dati del sito. Eventuali limiti assoluti o di inattività vanno configurati e verificati separatamente sul server; nessuna modifica Supabase in questo incarico. La scadenza JWT memorizzata non autorizza da sola il ripristino.

### Avvio, verifica e rotazione

Il bootstrap inizializza il percorso locale esistente e, se trova una sessione ordinaria salvata, passa dal nuovo `authenticationLifecycle.restore`. La presentazione precedente viene sospesa/pulita; non vengono mostrati calendari cloud sulla sola base del record locale. Il provider ripristinato riusa lettore e writer verificati e la selezione calendario/ruolo corretta dalla v78.

Il ripristino **esegue sempre refresh server-side**, anche con JWT salvato non scaduto, poi verifica l'identità tramite Auth `/user`, ruolo authenticated, conferma email e identità attesa. Soltanto dopo verifica salva la coppia ruotata, pubblica il contesto, rilegge catalogo/snapshot e avvia lo scheduler. Un refresh revocato, input malformato o identità inattesa non installano la sessione. Non vengono resuscitati handle cloud dalla pagina precedente.

Web Locks serializza refresh/ripristini fra contesti della stessa origine. Ogni tentativo verifica generazione in memoria, versione e intenzione persistente prima della scrittura; logout/cambio account spostano l'intenzione e impediscono la resurrezione di una risposta vecchia anche in caso di interleaving fra controllo e setItem. Un login già in coda non può sovrascrivere un'intenzione più recente. Una semplice rotazione dello stesso utente, con la stessa intenzione, non disconnette le altre schede: queste mantengono il proprio JWT ancora valido e usano il refresh token corrente solo sotto lock alla prossima rotazione. Un nuovo login, anche dello stesso utente, è invece una nuova intenzione.

I refresh continuano a rispettare le guardie delle bozze e dei tentativi incerti. Alla ripresa dopo sospensione/PWA, se il JWT è scaduto lo scheduler prova il refresh prima di considerare terminato l'accesso; nessuna operazione di salvataggio viene ripetuta automaticamente. La scadenza/revoca può comunque rendere inutilizzabile un contesto e il suo handle in memoria: non viene promesso il recupero del tentativo dopo logout/reload.

### Logout, altri contesti e risposte tardive

Logout invalida subito la generazione e pulisce le credenziali persistenti con marker di cancellazione; invia la revoca Supabase con scope local, senza terminare automaticamente sessioni su dispositivi indipendenti. Se l'access token non consente più il logout, può usare il refresh esclusivamente per ottenere la credenziale da revocare: non installa né salva quella sessione.

Gli eventi storage pertinenti e i controlli sincroni di contesto invalidano accesso e pubblicazione dopo logout o cambio account in un'altra finestra che condivide lo storage. I dati precedenti sono rimossi, i dialoghi attivi/accodati del vecchio contesto vengono annullati senza conservarne copie visive e l'utente riceve un percorso di nuovo accesso/locale. I controlli delle ricevute già presenti continuano a escludere risposte tardive. Un commit remoto già inviato non viene annullato da logout; l'avviso invita a rileggere il calendario prima di nuove modifiche.

Il trasporto pulisce anche credenziali ordinarie arrivate dopo abort/timeout e quelle divenute obsolete durante la verifica. Nessun errore include token o risposta Auth grezza. Revoca remota non raggiungibile: la sessione viene chiusa localmente e viene mostrato un avviso, senza dichiarare riuscita la revoca. Se il browser impedisce anche la pulizia dello storage, l'errore è esplicito: cancellare i dati del sito prima di lasciare un dispositivo condiviso. Non è tecnicamente possibile garantire la revoca server offline o cancellare uno storage negato dal browser.

I JWT eventualmente già copiati non vengono resi immediatamente inutilizzabili dalla sola revoca del refresh; restano soggetti alla loro scadenza e ai controlli RLS. Nessuna promessa di cancellazione globale di tutte le sessioni Supabase.

### Errori, offline e recovery

Rete assente al reload: nessun contesto cloud verificato e nessuna nuova cache offline di calendari; il record non consumato viene conservato per un ripristino esplicito successivo, con messaggio recuperabile e possibilità di continuare in locale. Se il server ha già ruotato il token ma la successiva verifica di identità fallisce, il vecchio refresh consumato non viene riutilizzato: il record viene rimosso e serve un nuovo accesso. Questo caso non viene falsamente dichiarato un ripristino riuscito.

Storage non scrivibile: sessione solo in memoria quando è stato possibile rimuovere i dati precedenti, con avviso; se neppure la pulizia è possibile, il login fallisce in modo esplicito per evitare il ritorno silenzioso di un altro account. Record malformati non vengono installati. Senza supporto al coordinamento Web Locks la persistenza è disabilitata, lasciando disponibile il percorso locale e il login in memoria.

`restore` non invalida il verifier indipendente del recupero password. La pagina `/recovery/` non importa lo storage ordinario e non installa la sessione temporanea come login. Login esplicito, logout e gli altri cambi contesto mantengono le invalidazioni del recupero già previste; nessuna password o tentativo incerto viene aggiunto alla persistenza.

### Rischi e fonti

localStorage è leggibile da JavaScript nella stessa origine: XSS, estensioni compromesse, accesso al profilo del dispositivo e dispositivi condivisi restano rischi concreti. La cifratura con chiave disponibile allo stesso JavaScript non risolverebbe l'esposizione. OWASP raccomanda di evitare token in Web Storage; questo intervento soddisfa il ripristino nel client statico accettandone esplicitamente il limite. Per ridurre l'esposizione persistente serve il BFF con cookie HttpOnly descritto al §48, non un'etichetta “sicuro” o un cookie impostato dal browser.

Fonti ufficiali: [Supabase — sessioni](https://supabase.com/docs/guides/auth/sessions), [Supabase — logout e scope](https://supabase.com/docs/guides/auth/signout), [Supabase — limiti della revoca JWT](https://supabase.com/docs/reference/javascript/auth-signout), [OWASP — Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html). Il trasporto vanilla proprio non eredita automaticamente il persistSession del client supabase-js.

Browser e PWA condividono la sessione solo se il sistema condivide lo stesso storage dell'origine. Profili, contenitori privati o installazioni isolate possono richiedere login separato; nessun trasferimento automatico di credenziali fra contenitori/dispositivi. Il sistema può eliminare lo storage, e non viene promesso che la PWA mantenga sempre l'accesso in presenza di eviction o policy private.

### Test predisposti e distribuzione

Nuovo `tests/cloud-session-persistence.test.mjs`: reload con verifica server, token scaduto e revocato, rete assente, errore dopo rotazione, logout/remoto non confermato, logout con JWT scaduto, rimozione bloccata, più contesti browser/PWA, cambio account, vecchie risposte/invii in coda, interleaving al setItem, storage indisponibile, origine esclusa/Web Locks assente, partizione PWA isolata, identità inattesa, provider reale con trasporto controllato e assenza di persistenza recovery/handle.

Aggiornati test lifecycle (ripristino e avviso logout), recovery (verifier conservato durante restore), hardening Auth (revoca della credenziale tardiva distinta), scheduler (ripresa dopo scadenza), dialoghi (annullamento/scrubbing del vecchio account) e precache. Test tutti scritti ma **non eseguiti**. Nessun browser, server, build o operazione remota avviato; nessun deploy, commit o push.

Cache **turni-gloria-v79**, **58 risorse** con il nuovo modulo distribuito. Strategia network-first e attivazione differita invariate. Non modificati SQL, regole dei turni, IndexedDB, RPC o custode del salvataggio.

### Procedura manuale da eseguire dopo i test e la distribuzione autorizzata

Usare soltanto gli account sintetici e la fixture già presenti; non cancellarli e non inviare nuove email. Non mostrare valori dello storage, URL Auth, JWT, refresh token o intestazioni Authorization in screenshot/log condivisi.

1. Sul client cloud di sviluppo v79 accedere con l'account sintetico A; aprire il calendario/turno già usati. Ricaricare con rete disponibile: atteso ripristino dopo verifica Auth e lettura cloud, nessuna password richiesta. Modificare/salvare il turno e ricaricare: dato persistito, una sola revisione per il salvataggio confermato.
2. Chiudere e riaprire browser/PWA nello stesso profilo: atteso ripristino se storage e sessione server sono ancora disponibili. Provare la PWA installata realmente; se ha un contenitore distinto, atteso login separato, non importazione delle credenziali del browser.
3. Aprire due finestre della stessa origine; ricaricarle ravvicinate e lasciare avvenire il refresh. Atteso nessun passaggio a un altro account e nessuna disconnessione dovuta a una normale rotazione dello stesso utente. Dopo sospensione oltre la scadenza JWT, riaprire con rete: atteso tentativo di refresh prima della terminazione; non modificare l'orologio o incollare token per questa prova.
4. In una finestra premere Esci e torna in locale; nell'altra atteso rimozione della vecchia presentazione e richiesta di accesso/locale. Reload non deve ripristinare A. Accedere come B: nessun calendario/proposta di A deve essere pubblicato. Sessioni su dispositivi indipendenti non vengono dichiarate revocate da scope local.
5. Dopo un login valido, provare un reload offline: atteso messaggio di accesso non verificato, nessun dato cloud inventato come cache autenticata. Tornare online e riprovare l'accesso; il locale resta utilizzabile. Un logout offline deve avvertire della revoca remota non confermata, senza ripristino automatico delle credenziali locali cancellate.
6. In un profilo di prova con storage bloccato o senza Web Locks, atteso avviso di sessione solo in memoria oppure errore esplicito se non si possono rimuovere dati precedenti. Non bloccare/cancellare lo storage del profilo personale per simulare il caso. Le prove controllate dei token revocati, interleaving e risposte perse sono nei test e non richiedono email.
7. Con una proposta non salvata o un esito incerto, verificare protezioni di uscita e Verifica esito invariati; logout/reload non promettono di conservare proposta o ID. Dopo rientro rileggere il calendario prima di creare una nuova operazione. Controllare focus, annunci, dialoghi interrotti, mobile e movimento ridotto; nessuna di queste prove reali è già dichiarata superata.

Comandi a cura dell'utente:

```powershell
node --test tests/cloud-session-persistence.test.mjs tests/cloud-auth-session.test.mjs tests/cloud-auth-transport.test.mjs tests/cloud-auth-hardening.test.mjs tests/cloud-session-provider.test.mjs tests/authentication-lifecycle.test.mjs tests/authentication-recovery.test.mjs tests/session-scheduler.test.mjs tests/dialog.test.mjs tests/cloud-lifecycle-integration.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/manual-types.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
node scripts/build-static.mjs
```

## 50. Creazione cloud — primo blocco atomico isolato (migrazione 015)

### Stato confermato dall'utente

L'utente comunica **1236 test applicativi superati** e collaudo browser positivo di Modifica cloud e persistenza della sessione. La fixture sintetica di prova è stata rimossa con tutti i conteggi a zero. Si registra soltanto quanto confermato: screen reader, prestazioni misurate e prove PWA/dispositivi specifici non citati restano aperti. Questi esiti precedono il nuovo blocco SQL e non lo verificano.

Avvio di questo intervento su `5.-feature/sviluppo-cloud`, HEAD `0e219c1a7192dbc2a3eca713531bbed3dc0b3462`, working tree pulito. Letti AGENTS, piano, schema/RLS 001–002, catalogo 005, ricevute/rinomina 006, validatori e salvataggio fino alla 014, router e creazione locale. Nessuna migrazione già applicata viene modificata.

### Censimento del contratto necessario

| Aspetto | Stato/decisione del blocco |
| --- | --- |
| Creazione locale | `storage.createCalendar({name,shifts={},shiftTypes=[]})` crea metadati/snapshot in una transazione, revisione 0 e origine ICS nuova. La UI locale passa `createDefaultShiftTypes()` esplicitamente; non è il backend a scegliere le tipologie |
| Nome cloud | Decisione già approvata: unicità fra calendari attivi dello stesso proprietario; omonimi fra proprietari diversi ammessi. Trim JavaScript-equivalente, 1–60 caratteri Unicode, NFC/collation ICU esistenti per l'unicità, come rinomina 006 |
| Identità e proprietà | Nuovi ID calendario e origine ICS generati dal server; proprietario derivato esclusivamente da auth.uid(). Nessun parametro per scegliere un altro proprietario |
| Ruoli | Ogni utente authenticated con identità valida può creare nel proprio catalogo. Essere editor/viewer/estraneo rispetto a un altro calendario non impedisce di diventare proprietario del proprio; non conferisce accesso ai calendari altrui |
| Stato iniziale | revision=0, access_revision=0, nessun turno/membro/invito. Catalogo iniziale delle tipologie fornito esplicitamente, default vuoto. Il futuro client potrà passare i default locali; non vengono duplicati/hardcoded nel SQL |
| Tipologie | Riutilizzo del validatore privato 007 con mappa turni vuota, rifiuto campi non mappati, ordine dell'array persistito in position. Nessun recupero o normalizzazione silenziosa dei record. Stato archived valido ammesso come nel catalogo; non è un import di turni |
| Revisione attesa | Non applicabile a un oggetto nuovo: il chiamante non può scegliere revisione iniziale o simulare un aggiornamento. Il successivo salvataggio usa la revisione letta dal calendario |
| Ricevuta | Minima `{ok:true,calendarId,revision:0}`, collegata ad autore/ID operazione/impronta server e calendario. Nessun nome, snapshot, origine o catalogo corrente nel replay |
| Risposta persa | Ritentare stesso ID e identico payload canonico. Nessuna nuova operazione automatica; ricaricare il catalogo è un'azione separata e non prova da sola che un esito HTTP incerto sia fallito |
| Catalogo e selezione | Dopo conferma/replay il futuro adattatore dovrà leggere catalogo e snapshot con JWT corrente; nessuna selezione UI implicita. Catalogo/ruoli/revisione possono essere cambiati nel frattempo |
| Cambio account | I futuri tentativi client devono essere legati a utente e generazione; una vecchia risposta non può attivare il calendario nel nuovo account. La RPC impedisce lettura di ricevute di un altro autore, ma non sostituisce le guardie client; il blocco corrente non collega adattatore/router/UI |

### RPC e transazione

Nuovo file `supabase/migrations/20261222001500_calendar_create.sql`:

```text
public.create_calendar(p_operation_id uuid, p_name text,
                       p_shift_types jsonb default '[]') -> jsonb
```

SECURITY DEFINER posseduta da postgres, search_path vuoto, auth.uid e claim role authenticated controllati esplicitamente. EXECUTE soltanto authenticated; PUBLIC, anon e service_role esclusi. Le scritture dirette e le RLS esistenti non vengono ampliate; il calendario nuovo è privato del creatore, senza membri impliciti.

Nome sottoposto al medesimo trim/limite della 006. L'impronta SHA-256 è calcolata sul server da versione del contratto, kind, nome pulito e JSONB delle tipologie: ordine degli array e valori esatti contano; ordine delle chiavi JSON non conta. Omissione/default dell'intero array equivale ad array vuoto; dentro un record omissione di archived e false esplicito restano payload differenti per l'idempotenza, pur mappandosi entrambi al valore SQL false.

Lock di operazione `(autore, ID)` e poi lock del catalogo del proprietario, con lo stesso ordine della rinomina 006. L'indice univoco esistente è comunque l'autorità finale per i nomi. Creazione dei metadati, inserimento tipologie, revisione iniziale e ricevuta avvengono nella stessa transazione. La FK del proprietario impedisce creazioni per un account inesistente/eliminato; nessun profilo viene creato di nascosto. Il catalogo 005 supporta già display name del proprietario nullo.

Replay di autore/ID/impronta identici restituisce la ricevuta prima di leggere dati correnti; nessuna ricreazione, incremento, rinomina o resurrezione di tombstone. Stesso ID con altro kind o payload produce PT409 `operation-id-reused`. Duplicato del nome dello stesso proprietario produce PT409 `calendar-name-conflict`; una rara collisione di identità generata dal server produce 40001 `calendar-identity-conflict` e rollback, non un falso conflitto del nome. Input invalido produce 22023; assenza di sessione/proprietario valido produce 42501. Nessuna ricevuta per i fallimenti: dopo rollback certo lo stesso tentativo può essere ritentato senza un nuovo ID.

Il nuovo CHECK `create_receipt_minimal` vincola i risultati create-calendar a ID stringa corrispondente alla FK e revisione numerica zero, senza campi extra. Eventuali vecchie ricevute create-calendar incompatibili fanno fallire la migrazione: nessuna riscrittura o pulizia remota automatica. La fixture SQL comune usava un segnaposto create-calendar senza calendario: ora usa `change-members` come ID riservato generico per i test RLS/collisione fra kind, senza fingere una ricevuta reale di creazione. Nessuna modifica alle migrazioni 001–014.

### Test predisposti e runner

- `015_calendar_create.sql`: autorizzazione/grant effettivi, metadati server e origine ICS, tipi/ordine/archiviazione, snapshot/catalogo, nomi limite/duplicati/NFC, input malformati e campi non mappati, ricevute e collisioni, stesso ID per altro autore, owner/editor/viewer, negazione diretta/anon/service, rollback tramite errore sulla ricevuta, retry e replay storico dopo rinomina/tombstone, CHECK anche contro identità JSON null.
- `support/create-api-cases.mjs`: Auth/JWT ordinari del runner esistente; creazione e catalogo/snapshot, ruoli e privato, omonimi, simulazione lato chiamante di prima risposta ignorata e replay, origine/revisione stabili, richieste HTTP parallele, rollback mirato e retry, tentativo di owner arbitrario, anonimo, scritture dirette negate, storico/tombstone. SQL amministrativo solo per fixture, metadati, fault injection e pulizia, mai come prova dei permessi.
- `run.sql` include il nuovo file; `run-local.mjs` lo scopre già automaticamente, senza modifiche superflue. `run-api.mjs` aggiunge `--create-only`, richiede 15 migrazioni e controlla i privilegi prima di creare account/fixture. Le selezioni precedenti mantengono il proprio perimetro di casi, ma il runner aggiornato richiede comunque la 015 applicata.

Il runner remoto usa soltanto dati sintetici e rimuove i calendari creati e le ricevute prima delle altre suite, preservando i conteggi delle fixture comuni. Rintraccia gli ID anche da ricevute di operazioni del run se una risposta non arriva; la pulizia è limitata a UUID del run e utenti sintetici. Il controllo finale comprende assenza di calendari, turni, tipologie, membri e ricevute; il runner principale rimuove poi gli account e verifica tutte le tabelle. Nessun dato/credenziale del progetto viene riportato nei file o nei risultati condivisi.

**Nessun test eseguito**, nemmeno mirato o sintattico. Nessuna build, server, browser, comando remoto, account o fixture avviati. I test SQL sequenziali PGlite non provano contesa fra connessioni: i casi HTTP paralleli scritti devono ancora essere collaudati sul server reale, inclusi tempi/lock e gestione delle condizioni concorrenti. Nessuna certificazione di prestazioni o concorrenza esaustiva.

### Passi successivi e limiti

Questo intervento termina sulla RPC e il suo collaudo predisposto. Ancora da autorizzare separatamente: adattatore di creazione con tentativo immutabile e identità di account, percorso esplicito nel router, sincronizzazione catalogo/selezione e UI con esito incerto/conflitto. **Crea calendario cloud resta bloccato**; Modifica cloud, sessione ordinaria, recupero, IndexedDB e cache v79/58 risorse restano invariati. Nessun nuovo asset applicativo richiede cache aggiornata.

Prima del collegamento UI occorre decidere il testo/percorso per conflitto nome e confermare quali tipologie iniziali inviare (il contratto permette i default locali, senza sceglierli al posto del prodotto). Ricevute senza scadenza fisica come da decisione precedente; pulizia, trasferimento proprietà e tombstone restano fuori perimetro. La creazione non accetta un originId scelto dal client e non sostituisce il futuro import cloud rigoroso.

### Comandi, esclusivamente a cura dell'utente

Prima i controlli locali:

```powershell
$sqlTools = Join-Path $env:TEMP 'turni-step2-sql'
node supabase/tests/run-local.mjs $sqlTools 015_calendar_create.sql
node supabase/tests/run-local.mjs $sqlTools
node --test
```

Solo dopo esame dei risultati locali ed eventuale applicazione separatamente autorizzata della 015 a turni-dev, collaudo Data API futuro (non eseguito qui, crea/rimuove account sintetici):

```powershell
$supabaseCli = '<percorso locale di supabase.exe>'
node supabase/tests/run-api.mjs $supabaseCli --create-only
node supabase/tests/run-api.mjs $supabaseCli
```

Nessun commit o push effettuato; fermarsi per la valutazione prima del collegamento al client.

## 51. Adattatore isolato di creazione cloud — tentativo e rilettura separati

### Stato precedente confermato dall'utente

La migrazione 015 è applicata su turni-dev. Esiti comunicati: **1236 test applicativi, 1135 controlli SQL locali, 108 Data API mirati e 506 Data API complessivi superati**, fixture rimosse. Questi esiti verificano il blocco precedente, non il nuovo adattatore client. La descrizione della 015 come non applicata al §50 e nei resoconti originari è storica.

Avvio sul branch `5.-feature/sviluppo-cloud`, HEAD `0e219c1a7192dbc2a3eca713531bbed3dc0b3462`. Preservate le modifiche locali preesistenti di migrazione/runner/test/documentazione. Letti AGENTS, RPC 015, catalogo/lettore, provider di sessione e adattatore di salvataggio. Nessuna modifica a SQL, IndexedDB, sessione ordinaria, bootstrap, router o UI.

### Perimetro e composizione

Nuovo `src/services/cloud-create-adapter.js`, fabbrica `createCloudCreateAdapter(options)`, non registrata nell'app. Compone `createCloudReadAdapter` per verificare il JWT e validare catalogo/snapshot, e riusa i validatori puri delle tipologie. Non importa il provider singleton e non legge credenziali dallo storage Auth ordinario o da recovery. La futura composizione con il provider è un incarico distinto: qui il JWT ordinario viene fornito esplicitamente tramite setSession, come nell'adattatore isolato di salvataggio.

Nessuna nuova dipendenza, UI o modalità di autenticazione; il salvataggio esistente non viene rifattorizzato. La piccola mappatura delle tipologie riguarda il DTO della creazione, non un nuovo sistema di persistenza. Il file non è importato dal grafo distribuito: cache **v79/58 risorse** e artefatto applicativo conservati, nessun aggiornamento Service Worker necessario.

### API e contratto

- `setSession({accessToken,userId})`: verifica Auth `/user`; solo JWT ordinari e configurazione HTTPS/chiave pubblica consentiti dal lettore esistente. Nessun dato pubblicato prima della verifica. `setSession(null)` e `invalidate()` sono confini forti e distruggono tutti gli handle. Un account diverso, anche se la verifica non riesce, invalida gli handle del precedente quando il cambio è esplicito; un'identità diversa rilevata dal server li distrugge prima di essere installata.
- `prepareCreateAttempt({name,shiftTypes=[]})`: prepara ma non invia. Restituisce `{ok:true,outcome:'prepared',context,attempt}`. L'handle è opaco/frozen e contiene solo operationId; nome, catalogo canonico e corpo JSON sono privati e detached. Nessun ID calendario/origine scelto dal client; la RPC li genera.
- `createCalendar(attempt)`: invio iniziale esplicito. Un handle già inviato senza conferma richiede `replayCreateAttempt`, non un altro invio implicito; chiamate concorrenti allo stesso handle condividono il task. Se la ricevuta è già nota non chiama più la RPC, ma passa soltanto alla rilettura.
- `replayCreateAttempt(attempt)`: solo dopo un invio; usa stesso operationId e identico corpo. Può ritentare anche un rifiuto con rollback certo, su scelta esplicita, senza nuova operazione. Nessun retry automatico né variazione di payload. Un rifiuto di un replay non trasforma in fallimento certo un commit precedente ancora incerto.
- `readCreatedCalendar(attempt)`: richiede ricevuta confermata, rilegge soltanto catalogo e snapshot; è il percorso dopo un errore di rilettura. Non chiama create_calendar e non alloca un ID nuovo.
- `getContext()` e `isCurrent(result)`: controllo immediato prima di pubblicare. isCurrent riconosce solo risultati emessi da questa istanza, con la sessione corrente; copie/oggetti fabbricati non sono conferme. Una rilettura nuova rende obsoleto il risultato di catalogo precedente. Nessuna installazione di stato applicativo avviene nell'adattatore.

### Payload canonico e ricevuta

Nome trim secondo JavaScript, 1–60 code point, come 015/006; nessuna conversione di maiuscole, accenti o normalizzazione NFC sul valore visualizzato. Il server rimane autorità finale per unicità e collation. Il catalogo iniziale deve essere un array denso di record semplici, con soli id/code/description/color/archived: rifiutati getter, proprietà extra, ID duplicati, codici attivi ambigui e record malformati. Confronti delle sigle riusano normalizeTypeCode; ordine, valori, colore, ID e omissione di archived restano quelli inviati. Le tipologie archiviate valide sono ammesse come dalla 015. Non vengono iniettate tipologie predefinite, turni o metadati utente.

UUID operazione generato una volta dopo validazione, controllato e non riutilizzato nell'istanza. Il corpo `{p_operation_id,p_name,p_shift_types}` è serializzato una sola volta e non viene ricostruito dai campi mutabili al replay. Access token e credenziali restano soltanto in memoria; richieste con credentials omit, cache no-store, redirect error e header JWT dell'utente verificato, mai chiavi amministrative.

Una risposta 2xx conferma soltanto se è esattamente `{ok:true,calendarId:<uuid>,revision:0}` e la sessione è ancora corrente. La ricevuta privata viene salvata **prima di qualsiasi attesa della rilettura**. Doppio clic o replay di un successo non riscrivono il calendario. La revisione zero restituita è storica di creazione, non la revisione corrente del futuro snapshot.

### Risultati, errori e incertezza

Successo: `{ok:true,outcome:'confirmed',operationId,calendarId,revision:0,receipt,context,refresh}`. Se `refresh.ok:true`, `data` contiene catalogo e snapshot validati e detached. Se la rilettura fallisce con sessione ancora verificata, il risultato resta confirmed e isCurrent può essere true, ma `refresh.ok:false` contiene solo un codice recuperabile e **data è assente**. Il controller futuro deve distinguere queste due condizioni e non mostrare il calendario come caricato solo perché la creazione è confermata.

Catalogo privo del calendario o snapshot nullo: `calendar-unavailable`, senza smentire la ricevuta storica. Revisione/nome cambiati tra le due letture: `catalog-snapshot-changed`, nessuna coppia incoerente esposta. I due RPC di lettura non sono una singola transazione: il controllo non promette atomicità complessiva né elimina cambi ACL/metadati successivi. La RLS e l'autorizzazione server restano sempre autorevoli.

Primo invio con PT409 calendar-name-conflict o operation-id-reused: rifiuto certo con conflict=true, nessuna ricevuta/data. Permesso negato o errori noti 22023/P0001: rifiuto, nessuna falsa conferma. Rete/timeout/429/5xx, body illeggibile o risposta non conforme: outcome uncertain, replayRequired=true. Un solo tentativo in corso/incerto blocca preparazione o invio di un altro, anche se si cambia nome; nessun nuovo operationId viene generato per recuperare l'incertezza. Il server può avere effettuato il commit anche se fetch è stato abortito.

Le deadline coprono fetch e parsing della risposta anche quando AbortSignal viene ignorato. Letture e verifica Auth hanno a loro volta un esito limitato nel tempo; una risposta tardiva non cambia il risultato già consegnato. Nessun errore include corpo Auth/SQL grezzo, token o payload sensibili.

### Account, generazioni e durata in memoria

Logout, invalidate e cambio account eliminano gli handle. Le vecchie risposte non espongono receipt, calendarId, catalogo o snapshot al nuovo contesto. Un rinnovo verificato dello stesso utente può conservare il tentativo e consentire replay **esplicito** con il nuovo JWT; i risultati della generazione precedente non tornano correnti. Una verifica fallita non espone dati e può conservare privatamente il tentativo per una successiva verifica dello stesso utente; non installa una sessione né permette l'invio senza Auth valida.

Se Auth scade durante la rilettura, nessuna vecchia ricevuta è pubblicata nel contesto invalido. La conferma privata può essere riletta dopo verifica dello stesso utente, senza ripetere la creazione. Logout/account diverso cancellano comunque tale memoria.

Reload/chiusura/processo terminato perdono handle, payload e ricevuta in memoria. Lo storage della sessione ordinaria non viene esteso a questi tentativi. Dopo reload occorre rileggere il catalogo e lo stato corrente; non creare automaticamente una sostituzione, né considerare il solo nome come ricevuta della vecchia operazione. Una nuova istanza rifiuta handle provenienti dalla precedente. Persistenza/recupero duraturo dei tentativi richiederebbero un altro contratto, non autorizzato qui.

### Test scritti e stato effettivo

Nuovo `tests/cloud-create-adapter.test.mjs`, trasporto controllato: preparazione/copia/campi non mappati, limiti Unicode, catalogo vuoto e archiviati, ID riutilizzati/getter/sparse array, doppio clic, risposta persa, replay identico, rollback certo, conflitti, risposta malformata, rilettura fallita e solo retry delle letture, tombstone, omonimi fra proprietari, revisione concorrente, account/logout/invalidate, token rinnovato/verifica fallita, Auth scaduta dopo commit, cataloghi obsoleti, mutazione del risultato dal chiamante, reload e timeout con fetch/body che ignorano abort.

Test scritti ma **non eseguiti**, neppure mirati o sintattici. Nessuna build, server/browser, prova JWT reale o comando remoto avviati. Nessun account o fixture creati. Nessun commit/push. I nuovi casi controllati non certificano la composizione futura con lifecycle, UI, PWA o concorrenza reale; il collaudo Data API già comunicato riguarda la 015, non l'adattatore appena scritto.

Modificati in questo intervento soltanto il nuovo adattatore, il nuovo file test, questo piano e README Supabase. Migrazioni/test SQL e runner locali preesistenti preservati. La UI continua a permettere soltanto Modifica cloud; Crea resta bloccato. Prima di abilitarlo serviranno composizione nel provider, confine/router esplicito, controller con gestione di esito incerto e stato 'creato ma non ancora caricato'.

```powershell
node --test tests/cloud-create-adapter.test.mjs tests/cloud-read-adapter.test.mjs tests/cloud-save-adapter.test.mjs tests/cloud-session-provider.test.mjs tests/persistence-contract.test.mjs
node --test
```

## 52. Collaudo Data API del client di creazione isolato

### Stato e perimetro

Esiti comunicati dall'utente: **36 test mirati e 1272 applicativi complessivi superati** per l'adattatore del §51. La RPC 015 è applicata su turni-dev con **108 Data API mirati e 506 complessivi superati**. Questi risultati non vengono attribuiti al nuovo collaudo del client effettivo.

Verificati branch `5.-feature/sviluppo-cloud`, HEAD `0e219c1a7192dbc2a3eca713531bbed3dc0b3462` e stato Git; conservate le modifiche locali di migrazione 015, adattatore e relativo collaudo precedente. Letti AGENTS, piano, adattatore e runner Data API. Nessuna modifica al modulo applicativo dell'adattatore: dalla revisione del codice non è emerso un difetto concreto da correggere, ma il nuovo collaudo rimane da eseguire.

### Composizione del collaudo

Nuovo `supabase/tests/support/cloud-create-adapter-api-cases.mjs`: importa il vero `createCloudCreateAdapter`, senza duplicarne la logica. Ogni sessione viene verificata con Auth `/user`; richieste di creazione e riletture usano la chiave pubblicabile e il JWT ordinario dell'account sintetico. Nessuna chiave amministrativa fornita all'adattatore. Setup di Auth/condivisione e pulizia riusano invece il runner amministrativo esistente e non sono presentati come prove dei permessi.

Il probe già usato per il salvataggio accetta ora un'opzione limitata ai due endpoint ufficiali di scrittura: per ogni istanza ammette soltanto quello selezionato, oltre ad Auth, catalogo e snapshot. Nel profilo creazione riconosce la ricevuta esatta con UUID calendario e revisione zero; il default del profilo salvataggio rimane invariato. Endpoint amministrativi, altra origine, query e credenziali nell'URL sono esclusi. Non registra header/JWT; i corpi sintetici sono conservati soltanto in memoria per confronto e cancellati alla chiusura.

### Casi predisposti

- Creazione privata confermata, nome preparato detached dai campi mutabili, tipologie iniziali attive/archiviate con campi e ordine intatti, origine ICS server, nessun turno e revisione zero. Catalogo e snapshot sono riletti attraverso il vero adattatore e confrontati.
- Nome duplicato per proprietario e riuso dello stesso ID operazione con payload diverso da una seconda istanza: rifiuto certo senza falsa ricevuta né alterazione di quella originale.
- Editor, lettore ed estraneo rispetto al calendario iniziale possono creare calendari propri, inclusi omonimi fra proprietari; non possono leggere il nuovo calendario privato altrui. Condivisione sintetica successiva verifica un catalogo con omonimi distinti per ID e proprietario. Scritture dirette negate e anonimo privo di EXECUTE verificati separatamente con Data API.
- Perdita **simulata**: il trasporto riceve e valida una risposta reale di successo dopo il commit, poi la scarta. Una lettura con JWT ordinario conferma ricevuta e snapshot già presenti prima del replay. Il client deve restare incerto, bloccare nuovi ID e richiedere replay esplicito dello stesso corpo. Nessuna seconda creazione automatica; ulteriori recuperi dopo conferma sono soltanto letture.
- Rilettura del catalogo scartata dopo il commit: la creazione resta confermata, senza dati caricati; `readCreatedCalendar` rilegge senza invocare ancora create_calendar.
- Risposta reale di successo trattenuta durante un cambio account verificato: il risultato precedente non espone ricevuta, ID o dati nel nuovo contesto. L'handle non è riutilizzabile neppure tornando al primo account; il calendario remoto può comunque esistere ed è leggibile dal proprietario originale.

La perdita/consegna tardiva è un'iniezione controllata **dopo una risposta realmente ricevuta**, non una prova di disconnessione fisica, rete mobile, proxy o comportamento di una PWA installata. Non certifica la futura integrazione nel provider, router o interfaccia.

### Fixture e pulizia

Usati soltanto i quattro account sintetici del runner. Gli ID operazione sono UUID generati per il run. Nel finally vengono sbloccate le risposte trattenute, invalidate le sessioni degli adattatori e attesi i task prima della pulizia. Gli ID calendario da rimuovere derivano da ricevute limitate ad autore/operazioni del run con ulteriore verifica del proprietario sintetico: una risposta HTTP da sola non autorizza cancellazioni. Gli ID verificati sono registrati anche nella pulizia generale del runner.

Eliminati e contati calendari, tipologie, turni, membri, inviti e ricevute del blocco; la pulizia generale rimuove account Auth/profili e ricontrolla tutte le tabelle delle fixture. Esaminare `cleanupComplete:true`: un errore di pulizia non costituisce collaudo riuscito. Nessuna fixture creata o rimossa durante questo incarico, perché il runner non è stato avviato.

### Test locali e comandi

Nuovo `tests/cloud-create-adapter-probe.test.mjs`: perdita monouso, revisione zero, ricevute malformate/rifiutate non trasformate in successi, gate di consegna/fallimento, rilascio alla chiusura, cancellazione dei corpi, endpoint vietati e composizione con il vero adattatore su trasporto controllato. Riutilizzata la regressione del probe di salvataggio. Test scritti **senza eseguirli**; nessuna build, controllo sintattico, server, browser o comando remoto avviati.

Prima locali, a cura dell'utente:

```powershell
node --test tests/cloud-create-adapter-probe.test.mjs tests/cloud-save-adapter-probe.test.mjs tests/cloud-create-adapter.test.mjs
node --test
```

Poi collaudo reale mirato e regressione completa, sempre a cura dell'utente e con configurazione CLI esterna già esistente:

```powershell
$supabaseCli = '<percorso locale di supabase.exe>'
node supabase/tests/run-api.mjs $supabaseCli --create-adapter-only
node supabase/tests/run-api.mjs $supabaseCli
```

Il nuovo selettore conserva i preflight comuni su target `duksuhxqrdbzqojnbjku`, 15 migrazioni e privilegi attesi; `--create-only` resta distinto e verifica la RPC senza questo adattatore. Senza selettore vengono eseguiti entrambi insieme alle regressioni precedenti. Nessuna nuova migrazione o push SQL richiesti.

Modificati in questo intervento runner, helper di collaudo creazione, probe condiviso, nuovo test locale e documentazione. Applicazione, router, UI, SQL, IndexedDB, recupero password e cache **v79/58 risorse** invariati; Crea cloud ancora bloccato. Nessun commit o push. Attendere gli esiti prima di dichiarare verificato il nuovo collaudo o avviare altre integrazioni.

## 53. Bootstrap e percorso esplicito di creazione cloud — v80

### Stato precedente e perimetro

Esiti comunicati dall'utente per il blocco precedente: **46 test locali mirati, 1277 applicativi complessivi, 141 controlli Data API mirati e 580 complessivi superati**, con cleanupComplete:true. RPC 015 applicata su turni-dev. Questi esiti aggiornano il precedente §52, non verificano il collegamento nuovo.

Verificati branch `5.-feature/sviluppo-cloud`, HEAD `0e219c1a7192dbc2a3eca713531bbed3dc0b3462` e stato Git. Modifiche locali preesistenti di migrazione, adattatore, test e runner conservate. Letti AGENTS, piano, adattatore di creazione, provider Auth, bootstrap, contratto/router, catalogo e guardie della UI. Nessuna modifica SQL, IndexedDB o flusso editor.

Il contratto mancante era la composizione fra sessione ordinaria, tentativo opaco e contesto applicativo. È implementata soltanto la capability tecnica: **Crea cloud non è abilitato nell'interfaccia**. Nessun controllo, percorso visivo o animazione aggiunti. Il metodo legacy persistence.createCalendar continua a restituire read-only nel cloud e ad usare IndexedDB in locale. Modifica turno mantiene il proprio writer e i propri permessi.

### Provider e bootstrap

`cloud-session-provider.js` compone anche createCloudCreateAdapter con le stesse opzioni pubbliche, senza nuova Auth session e senza leggere token dalla UI o dal recovery. Il collegamento usa soltanto l'accesso ordinario già verificato da Auth. La verifica `/user` dell'adattatore è **lazy**, alla prima prepareCreateAttempt esplicita; le preparazioni concorrenti condividono la verifica. Login, restore, letture e salvataggio Modifica non aggiungono richieste per la creazione se questa capability non è usata.

Provider e facade applicationCloud espongono prepareCreateAttempt, createCalendar, replayCreateAttempt, readCreatedCalendar e invalidateCreateAttempts. La preparazione è asincrona a questo livello, mentre il contratto dell'adattatore isolato resta sincrono. Le conferme conservano la provenienza dell'adattatore per isCurrent: una copia del risultato non è una conferma valida. L'invalidazione della sola creazione non tocca il writer Modifica o la persistenza Auth.

SignIn, restore, refresh, signOut e invalidate restano confini di generazione del provider come per il writer esistente: distruggono handle e conferme di creazione. Anche un refresh dello stesso account cambia il contesto applicativo, quindi questo blocco non promette recupero dell'handle attraverso un refresh. L'adattatore isolato supporta contratti più ampi di rinnovo, ma il bootstrap li restringe al contesto corrente. Non introdotta alcuna persistenza dei tentativi.

### Capability del router

`createApplicationPersistence` accetta cloudCreateAdapter opzionale; il singleton inietta applicationCloud. Il router espone separatamente `cloudCreate`:

```javascript
const prepared = await boundary.cloudCreate.prepareCreateAttempt({ name, shiftTypes });
// Solo se prepared.ok; conservare questo handle nello stesso contesto.
const result = await boundary.cloudCreate.createCalendar(prepared.attempt);
// Dopo esito incerto: replay esplicito del medesimo handle.
const recovered = await boundary.cloudCreate.replayCreateAttempt(prepared.attempt);
// Dopo conferma con refresh fallito: solo letture.
const loaded = await boundary.cloudCreate.readCreatedCalendar(prepared.attempt);
```

Le righe illustrano percorsi alternativi: non costituiscono una sequenza automatica né autorizzano un controller UI. Il chiamante deve valutare l'esito prima di scegliere il passo seguente. Il router non aggiorna stato, catalogo visualizzato, revisione o calendario attivo.

Preparazione consentita solo in backend supabase con account verificato coerente. Non richiede un calendario selezionato o ruolo owner su un calendario altrui: ogni autenticato può creare un calendario di proprietà secondo la 015, anche se è viewer di un altro. Questo non abilita alcun altro comando cloud.

L'handle esterno contiene solo operationId ed è associato in WeakMap all'handle originario, account, generazione, backend e calendario selezionato al momento della preparazione. Il payload canonico rimane privato nell'adattatore. Chiamate concorrenti allo stesso handle condividono il task; il contatore busy comprende preparazione e invio/riletture e conserva la guardia operation-pending sulle transizioni coordinate.

Un cambio diretto di calendario/sessione/provider rende non correnti preparazioni e risultati. Il router ricontrolla dopo ogni attesa prima di esporre una ricevuta/dati; sul risultato obsoleto o al successivo accesso alla capability invalida lo scope precedente senza annullare un eventuale commit remoto. Un handle di un'altra istanza non è adottabile. La preparazione in un nuovo scope è esplicita, non un retry automatico del vecchio tentativo; il futuro controller dovrà prima rileggere il catalogo quando perde un esito incerto.

### Ricevuta, incertezza e riletture

Nessun successo prima della ricevuta minima valida nel contesto corrente. Dopo conferma, il vero adattatore rilegge catalogo e snapshot; ID e payload non vengono ricostruiti dal router. Il risultato contiene outcome confirmed, receipt, revisione storica zero e refresh. Se refresh.ok è false la creazione resta confermata, senza data: readCreatedCalendar ripete soltanto le letture, conservando l'esito già noto. Anche replay dopo conferma non invia nuovamente create_calendar.

Esito incerto: nessuna ricevuta pubblicata, nessuna nuova operazione sostitutiva nello stesso scope; l'adattatore richiede replayCreateAttempt con handle/ID/corpo identici. Nome duplicato e ID riutilizzato con payload diverso restano rifiuti certi. Non si può dedurre un fallimento certo da una risposta persa. Il chiamante futuro deve verificare immediatamente cloudCreate.isCurrent(result) e, per usare catalogo/snapshot, anche refresh.ok. Riletture nuove rendono obsolete quelle precedenti; il catalogo letto dalla creazione è isolato dalle normali letture del writer.

Logout, altro account, calendario/provider diverso, generazione cambiata o reload possono perdere l'handle: nessuna promessa di cancellazione del commit né recupero duraturo. Dopo la perdita occorrerà rileggere il catalogo prima di proporre altre creazioni. Questa UI di recupero non è implementata qui: è una condizione del successivo intervento prima di rendere Crea utilizzabile.

### Risorse e verifiche da eseguire

Il modulo cloud-create-adapter.js entra ora nel grafo distribuito tramite il provider. Cache **turni-gloria-v80**, **59 risorse precache**; aggiunto solo quel modulo, senza modificare rete-prima/fallback, attivazione differita o esclusioni Auth/API/recovery. Aggiornata l'aspettativa del test SW. Nessuna modifica all'adattatore isolato o al contratto SQL.

Nuovo tests/cloud-create-bootstrap.test.mjs con provider/facade/router reali e trasporto controllato: lazy verification, payload detached, ricevuta e riletture, risposta incerta/replay identico, doppio clic/busy, errori catalogo e snapshot, recupero solo letture, cambio account/logout/calendario/backend/refresh, Auth tardiva e risposta dopo commit, handle fra provider, conflitto e ricevuta malformata, guardie Crea per tutti i ruoli e regressione di Modifica/local persistence. Questi casi non sono prove di rete fisica, JWT reali di questa composizione o PWA installata.

Test scritti **senza eseguirli**, nessun controllo sintattico, build, server, browser o comando remoto. Nessun commit/push. Comandi per l'utente:

```powershell
node --test tests/cloud-create-bootstrap.test.mjs tests/cloud-create-adapter.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/persistence-router-save.test.mjs tests/cloud-session-provider.test.mjs tests/cloud-session-persistence.test.mjs tests/calendar-permissions.test.mjs tests/persistence-contract.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Restano da confermare gli esiti tecnici di questa integrazione. La successiva attivazione di Crea richiederà un incarico distinto per controller e percorso di recupero; nessuna prova manuale di creazione dalla UI è possibile né dichiarata in questo blocco.

## 54. Crea calendario cloud dalla UI — v81, da verificare

### Stato e perimetro

L'utente comunica **170 test mirati e 1296 complessivi superati** per il collegamento v80. La RPC 015 è applicata su turni-dev e l'adattatore isolato ha già superato il collaudo con JWT reali. Questi esiti non verificano il nuovo flusso UI.

Verificati branch `5.-feature/sviluppo-cloud`, HEAD `0e219c1a7192dbc2a3eca713531bbed3dc0b3462` e stato Git; conservate le modifiche locali precedenti. Consultati AGENTS, piano, Design System, specifica motion, percorso locale di creazione, bootstrap/provider/router, catalogo, dialoghi e guardie delle bozze. Nessuna modifica a SQL, IndexedDB, recupero password o al writer Modifica.

**Crea calendario cloud è ora utilizzabile nelle Impostazioni da un account autenticato**, anche con catalogo vuoto o ruolo viewer in un calendario altrui. È creazione di un calendario privato proprio; non estende canWrite né abilita Inserimento, Tipologie, rinomina/eliminazioni o altre mutazioni cloud. Il metodo legacy persistence.createCalendar resta read-only nel cloud e invariato in locale.

### Scelte del flusso e contratto

Nuovo `src/components/cloud-calendar-create.js`, fabbrica createCloudCalendarInterface con dipendenze iniettate. Il nome usa il prompt esistente e la sua validazione 1–60 code point; errori di nome duplicato/malformato sono riproposti come feedback del campo alla successiva apertura. Le tipologie iniziali sono quelle standard restituite dalla funzione pura createDefaultShiftTypes, come nel percorso locale: M2, M4, M4C, N e RP, con ID, descrizioni e colori esistenti. Questa UI non offre un editor di tipologie iniziali e non invia turni o metadati aggiuntivi. Il testo del prompt dichiara tale scelta prima dell'invio; la validazione server resta autorevole.

Il calendario corrente **non cambia automaticamente**: la creazione aggiorna soltanto il catalogo visualizzato, dopo ricevuta e riletture valide. Lo snapshot viene letto e validato dal percorso cloudCreate, ma non installato sul calendario attivo. Le proposte degli editor non sono resettate. Per aprire il nuovo calendario si usa Apri nell'elenco, attraversando le guardie delle bozze già esistenti. Nessuna nuova logica di pubblicazione dello stato o salvataggio ottimistico.

Stati distinti:

- Preparazione/invio: controllo disabilitato, aria-busy e supporting text; prompt chiuso prima del commit. Doppio clic o recuperi concorrenti non inviano un'altra operazione. Le attività usano il coordinatore applicativo esistente.
- Ricevuta confermata nel contesto corrente e refresh riuscito: annuncio di creazione e catalogo aggiornato; è disponibile l'apertura esplicita. Nessun successo prima della ricevuta valida.
- Ricevuta confermata, letture fallite: «Calendario creato», comando **Riprova caricamento**; chiama soltanto readCreatedCalendar, mai una seconda create_calendar. Un errore di aggiornamento dell'interfaccia dopo ricevuta conserva anch'esso il recupero delle letture.
- Risposta incerta: nessun successo, **Verifica esito** usa esclusivamente replayCreateAttempt con handle/ID/payload originali. Una nuova creazione resta bloccata. **Aggiorna elenco** può leggere il catalogo ma non risolve l'incertezza né sostituisce la ricevuta: Verifica esito rimane necessaria.
- Nome già usato: messaggio specifico e possibilità di riaprire il prompt con il nome precedente. Un rifiuto certo permette un nuovo tentativo esplicito, con un nuovo ID per un payload diverso. Altri rifiuti certi sono distinti da esito incerto; nessun retry automatico.

Tutti i risultati vengono ricontrollati contro il contesto applicativo e cloudCreate.isCurrent prima della pubblicazione. Cambi calendario/account/backend, logout, scadenza e risposte tardive non pubblicano il risultato precedente. I dettagli interni non mostrano token, ID operazione, payload o errori Auth/SQL grezzi. Nome e handle restano soltanto in memoria del contesto.

### Uscita, sessione e perdita degli handle

Una navigazione via dai pannelli lascia in memoria il tentativo e avverte che si può tornare nelle Impostazioni per verificarlo. Cambiare calendario o account/logout richiede una conferma che spiega la possibile creazione già avvenuta e la perdita della verifica al cambio contesto. Annullare la conferma preserva il tentativo. La richiesta già inviata non viene dichiarata cancellata. Il refresh di sessione in background viene rinviato durante tentativi attivi/incerti o creazioni confermate ancora da caricare; la scadenza reale rimane un confine forte.

Prima di reload/chiusura il controller richiede la conferma nativa del browser per un tentativo attivo, incerto o confermato non letto. Il browser può mostrare soltanto il proprio testo e può non mostrare il prompt in ogni circostanza; il messaggio esplicativo è quindi sempre presente anche nella pagina. Non si aggiunge alcuna persistenza dell'handle. Un ritorno in memoria mantiene la verifica finché il contesto è valido; una nuova pagina la perde.

Dopo una perdita rilevata del contesto, Crea resta bloccato fino a un **Aggiorna elenco** riuscito; la lettura fallita mantiene il blocco. Dopo un reload completo, il login/restore rilegge già il catalogo prima della pubblicazione e resta disponibile Aggiorna elenco. Leggere il catalogo non prova che una vecchia richiesta sia fallita: una creazione in volo può completarsi dopo quella lettura. Non si promette riconciliazione duratura né si deduce un esito dal solo nome; controllare i calendari esistenti prima di un nuovo invio esplicito. Non vengono creati calendari sostitutivi automaticamente.

### Accessibilità, motion e risorse

Supporting text statico con role status/live polite, comandi nativi e focus su un controllo ancora visibile (oppure sul riepilogo). Se il focus è passato a un altro controllo, non viene spostato al completamento. Contesto cambiato: nessun ritorno del focus al vecchio account. Il prompt mantiene errore associato al campo, Esc, backdrop e semantica del dialogo esistente. Nessuna nuova coreografia: si riusa W-D al pin Material Web `86a9ab8b346eb38c333f1fa81d870ef52587fc12` della specifica §8.11; nessuna modifica a parametri, blur, Shared Axis X, Fade Through o reduced motion.

Nuovo modulo nel grafo: cache **turni-gloria-v81**, **60 risorse precache**. Nessuna variazione alla strategia rete-prima/fallback, attivazione differita, esclusioni Auth/API/recovery. Aggiornata l'aspettativa del test SW.

### Test scritti, da eseguire esclusivamente dall'utente

Esteso tests/cloud-create-bootstrap.test.mjs per integrare il controller UI con provider/router/adattatore reali e trasporto controllato: tipologie standard, catalogo e revisione zero, nessuna selezione automatica, annullamento, duplicato/nome corretto, errore certo, risposta malformata/incerta, replay identico, doppio clic, recupero sole letture, uscita/annullamento, beforeunload, cambio account/logout/calendario/provider, risposta tardiva, refresh catalogo fallito e focus non sottratto ad altri controlli. Aggiornati tests/calendar-permissions.test.mjs e il precedente caso di sola lettura della UI: resta negato il percorso legacy, mentre è ammessa la sola creazione propria. Le regressioni IndexedDB e Modifica restano nelle suite esistenti.

```powershell
node --test tests/cloud-create-bootstrap.test.mjs tests/cloud-create-adapter.test.mjs tests/calendar-permissions.test.mjs tests/calendar-selector.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/cloud-session-persistence.test.mjs tests/dialog.test.mjs tests/persistence-contract.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito dall'assistente. Nessun dato/account remoto creato. Nessun commit, push o deploy. Restano da confermare le nuove verifiche automatiche e le prove reali sotto.

### Prova browser con soli dati sintetici, a cura dell'utente

1. Dopo test e distribuzione separatamente gestiti dall'utente, aprire il client cloud di sviluppo con un account sintetico già esistente. Non usare dati personali, non richiedere email aggiuntive per questo collaudo. Annotare soltanto l'ID pubblico dell'account e un nome univoco come `Collaudo creazione UI v81 001`.
2. Entrare in Impostazioni → Crea calendario. Verificare che il prompt descriva calendario privato, tipologie standard e nessun cambio automatico. Annullare con Esc: nessun calendario deve essere creato; il focus deve tornare al comando.
3. Riaprire e confermare il nome sintetico. Atteso: stato occupato, una sola creazione anche con doppio clic, poi conferma e riga nell'elenco; calendario attivo invariato. Usare Apri e verificare calendario vuoto. Le cinque tipologie standard e revisione zero sono verificabili nel solo corpo JSON della risposta read_calendar_snapshot: la gestione Tipologie cloud resta bloccata. Non copiare header o token da Network. L'apertura attraversa le guardie delle bozze; Modifica cloud del calendario precedente resta operativa.
4. Riprovare deliberatamente lo stesso nome: errore specifico, nessun secondo calendario. Annullare il prompt successivo invece di consumare altri nomi sintetici.
5. Se viene osservato naturalmente un esito incerto, non ricreare: usare Verifica esito e controllare che rimanga un solo calendario. Dopo conferma ma caricamento fallito usare Riprova caricamento. Offline o bloccare una richiesta prima dell'invio non dimostra perdita della risposta dopo commit: i test controllati simulano precisamente quel caso, il browser non lo certifica automaticamente.
6. In uno stato di recupero verificare Resta qui/Continua, ritorno alle Impostazioni, avviso prima del reload e nessuna pubblicazione dopo logout/account diverso. Non dichiarare questi casi provati se lo stato non è stato effettivamente ottenuto. Controllare Tab, focus, annunci con screen reader solo se disponibile, temi, smartphone e PWA installata separatamente.
7. Aggiornare l'elenco dopo un reload: nessun nuovo invio automatico. Recuperare l'ID del **solo** calendario sintetico dalla riga DOM data-calendar-id o dall'esito RPC; non copiare header, token o schermate Network contenenti credenziali.

### Pulizia manuale circoscritta su turni-dev

L'eliminazione cloud nella UI resta bloccata. Per rimuovere soltanto il calendario di questa prova, usare SQL Editor del progetto `turni-dev` (`duksuhxqrdbzqojnbjku`), con privilegi amministrativi esclusivamente per pulizia. Non è una prova dei permessi ordinari. Sostituire gli UUID segnaposto con calendario e proprietario sintetici annotati e il nome con quello esatto scelto; se qualcosa non corrisponde, fermarsi. Non eliminare l'account sintetico preesistente.

```sql
begin;
do $$
declare
  test_calendar uuid := '00000000-0000-0000-0000-000000000000'; -- sostituire
  test_owner uuid := '00000000-0000-0000-0000-000000000000'; -- sostituire
  test_name text := 'Collaudo creazione UI v81 001'; -- nome esatto
begin
  if test_calendar = '00000000-0000-0000-0000-000000000000'::uuid
    or test_owner = '00000000-0000-0000-0000-000000000000'::uuid then
    raise exception 'Sostituire i segnaposto';
  end if;
  perform 1 from public.calendars where id=test_calendar and owner_id=test_owner
    and name=test_name and name like 'Collaudo creazione UI v81 %' and revision=0 for update;
  if not found then raise exception 'Calendario sintetico non corrispondente'; end if;
  if exists(select 1 from public.shifts where calendar_id=test_calendar)
    or exists(select 1 from public.calendar_members where calendar_id=test_calendar)
    or exists(select 1 from public.calendar_invitations where calendar_id=test_calendar)
    or (select count(*) from public.operation_receipts where calendar_id=test_calendar) <> 1
    or not exists(select 1 from public.operation_receipts where calendar_id=test_calendar
      and actor_id=test_owner and operation_kind='create-calendar') then
    raise exception 'Fixture modificata o condivisa: fermarsi e riesaminare';
  end if;
  delete from public.operation_receipts where calendar_id=test_calendar and actor_id=test_owner and operation_kind='create-calendar';
  delete from public.shift_types where calendar_id=test_calendar;
  delete from public.calendars where id=test_calendar and owner_id=test_owner;
  if exists(select 1 from public.calendars where id=test_calendar)
    or exists(select 1 from public.shift_types where calendar_id=test_calendar)
    or exists(select 1 from public.shifts where calendar_id=test_calendar)
    or exists(select 1 from public.calendar_members where calendar_id=test_calendar)
    or exists(select 1 from public.calendar_invitations where calendar_id=test_calendar)
    or exists(select 1 from public.operation_receipts where calendar_id=test_calendar) then
    raise exception 'Pulizia non completa';
  end if;
end;
$$;
commit;
```

Se si crea intenzionalmente una seconda fixture, ripetere soltanto con i suoi identificativi/nome verificati; nessuna cancellazione per prefisso globale. Un errore abortisce la transazione: non togliere le guardie per aggirarlo. Al termine Aggiorna elenco/login e verificare l'assenza del calendario, mantenendo gli altri calendari e l'account. Non attribuire cleanupComplete:true a questa procedura manuale prima di averla eseguita e verificata.

### Correzione del test editor mobile dipendente dalla data

L'utente ha segnalato il timeout nel caso `9.8.2c: uscita protetta dall’editor mobile e riapertura della modifica esistente` di tests/calendar-selector.test.mjs, in attesa di «Uscire senza salvare?». Dalla lettura del percorso e dalla data locale rilevata, **30 dicembre 2026**, il test partiva dal penultimo giorno del mese: il primo Avanti raggiungeva il 31, il secondo eseguiva completeManual e salvava la bozza. L'uscita successiva non aveva più modifiche pendenti. Nessuna prova del fallimento o del fix eseguita dall'assistente.

Il solo caso test ora usa esplicitamente il 1° gennaio dell'anno successivo a quello della fixture, evitando sia il confine del mese dopo due avanzamenti sia la collisione con il turno già presente. Aggiunte asserzioni su Avanti, permanenza nell'editor e snapshot ancora invariato **prima** dell'uscita; conservate quelle su annullamento, scarto, riapertura Modifica e dati finali. Nessuna modifica applicativa, cache o aspettativa indebolita. Rilanciare prima `node --test tests/calendar-selector.test.mjs`, poi `node --test`. Test non eseguiti; nessun commit/push.

## 55. Primo blocco isolato Inserimento cloud — custodia della bozza multi giorno

### Stato precedente e perimetro

L'utente conferma **1309 test applicativi superati** e prova browser positiva della creazione cloud v81: calendario presente nel catalogo anche dopo refresh; fixture rimossa con conteggi zero. Modifica turno cloud funziona. Gli esiti non certificano specifiche prove di esito incerto, screen reader, PWA installata o prestazioni non comunicate.

Verificati branch `5.-feature/sviluppo-cloud`, HEAD `7bb7a04f3fd2115eaf1aff37982251017f13d6d9` e working tree inizialmente pulito. Letti AGENTS, piano, controller Inserimento, bozza manualEntries, contratto di persistenza/router/writer, custode Modifica e RPC 014 con preparazione 013 e confronto 012. Nessuna modifica a SQL, IndexedDB, Modifica cloud, creazione, Auth o controller Inserimento.

Nuovo `src/services/cloud-insert-proposal.js`, fabbrica **createCloudInsertProposal({state,boundary})**. È un servizio isolato senza DOM, storage, timer o nuove dipendenze; non è importato da app, bootstrap, controller o provider. Non abilita comandi. **Completa inserimento cloud resta disabilitato**, così come l'accesso cloud all'editor Inserimento. Cache **v81/60 risorse** invariata: il nuovo file non appartiene al grafo distribuito o al precache; l'artefatto statico basato sul grafo non lo include.

### Regole confrontate e riusate

Il controller locale accumula una mappa per data civile, con array ordinati di voci già dotate di ID. shiftsIncludingDraft e completeManual accodano le voci della bozza alle voci salvate, senza sostituire la giornata; gli array vuoti vengono rimossi dal controller. Prima del completamento controllano tipologie attive, unicità globale degli ID e findShiftConflicts contro turni salvati e nuova bozza. Campi orari digitati ma non aggiunti e selezione corrente attraversano una validazione distinta del controller, prima di diventare manualEntries.

Il nuovo supporto riceve soltanto queste **voci già aggiunte alla bozza**, non campi DOM o un segnale di conferma dell'utente. Riusa getUsableActiveTypes, getShiftInterval e findShiftConflicts. Non genera o sostituisce ID turno, non taglia o sposta intervalli e non modifica i record originali. Accoda tutte le aggiunte allo snapshot completo preservando vecchi ID, date, tipi, valori e ordine; le tipologie rimangono esattamente quelle della base, comprese le versioni archiviate referenziate da vecchi turni. Una nuova voce non può usare un tipo mancante, ambiguo o archiviato. ID già presenti o duplicati fra giornate sono rifiutati, non interpretati come modifiche.

Intervalli semiaperti: gli estremi che si toccano non confliggono; controllati notte/giorno successivo e tutte le giornate della mappa, non soltanto il giorno visibile. Turni orari con durata positiva inferiore a 24 ore; orari uguali, date/orari malformati e rollover incoerenti rifiutati. Le giornate intere confliggono con gli intervalli che le attraversano. L'endDate notturno può essere già esplicito, come nel controller, oppure omesso secondo getShiftInterval: l'omissione resta nel payload, senza riempimento silenzioso.

Si validano come candidati soltanto le aggiunte: sovrapposizioni storiche fra vecchi turni invariati non vengono riparate o rifiutate se non coinvolgono le nuove voci, coerentemente con findShiftConflicts e la 012. L'anno 0000 resta rifiutato dal confine cloud esistente, senza ampliare/restringere la persistenza locale. L'adattatore save continua a validare il DTO completo e serializzarlo una volta; campi extra e valori non rappresentabili non vengono eliminati per far passare il salvataggio. La copia privata rifiuta getter, array sparsi, funzioni/cicli e strutture non di dati, senza invocare getter/toJSON.

Una base deve provenire dalla lettura **completa** del calendario alla revisione indicata, non da una vista filtrata. Il custode preserva tutte le voci ricevute ma non può inventare quelle che un chiamante gli avesse omesso. Una modifica remota concorrente corretta avanza la revisione: la 013 legge il vecchio snapshot server sotto lock e restituisce conflitto anziché accettare una base obsoleta. Non si carica automaticamente una nuova revisione per inviare il vecchio payload contro di essa.

### API e durata del tentativo

- **prepare({draft})**: solo owner/editor del calendario cloud attivo, con revisione sicura disponibile. Custodisce copie distinte di bozza, base e snapshot completo; chiama cloudSave.prepareSaveAttempt senza inviare. Nome del calendario, tipologie e turni già presenti non vengono modificati. Restituisce prepared e operationId; l'handle opaco rimane privato. Rifiuta una seconda proposta mentre ne custodisce una. Bozza vuota o giornate vuote non causano un salvataggio senza aggiunte. Nessun limite quantitativo nuovo.
- **save()**: invio esplicito del tentativo. Doppio clic o replay concorrente condividono il task. Fino a conferma non modifica dati, revisione o bozza del chiamante. Il coordinamento busy del router rimane quello esistente.
- **replay()**: dopo un invio usa lo stesso handle, ID, revisione e corpo serializzato. Un esito incerto impedisce save di nuovo e qualsiasi nuova proposta; nessuna operazione sostitutiva automatica. Può recuperare la ricevuta storica nello stesso contesto anche se nel frattempo la base pubblicata è cambiata, ma non la sovrascrive.
- **getProposal()**: copia detached di draft, snapshot, stato, operationId e revisione attesa; applied/canApply distinguono ricevuta e applicazione. Nessuna esposizione della vecchia bozza dopo cambio account/calendario/provider o logout. Mutare il risultato non cambia il tentativo.
- **applyConfirmed()**: passo **esplicito**, separato dall'esito remoto. Richiede ricevuta riconosciuta da cloudSave.isCurrent, identità/generazione attuali e stessa base/revisione custodite. Aggiorna shifts e revisione una sola volta, senza modificare le tipologie o il riferimento alla bozza esterna; una seconda chiamata risponde already-applied. Il supporto non può svuotare i campi o la bozza privata del controller, che non sono stati collegati.
- **hasPendingChanges()**: vero nello stesso contesto finché la proposta non è applicata, anche dopo conflitto o ricevuta ancora da applicare.
- **leave()**: perde esplicitamente la memoria e invalida i callback con un epoch. Restituisce mayHaveCommitted per un tentativo inviato non rifiutato certamente; non annulla il commit. Una nuova istanza non adotta l'handle perso. Il writer/router continuano a bloccare un nuovo tentativo nello stesso contesto se il vecchio è ancora incerto.

Risultati distinti: conflitto certo → status conflict, bozza intatta e insert-review-required fino a un futuro riallineamento; rifiuto certo → rejected senza replay automatico; risposta persa/illeggibile o ricevuta errata → uncertain e solo replay originale. Nessuna dichiarazione di successo su un errore. La conferma richiede operationId/calendarId/revisione attesa+1 corrispondenti e provenienza riconosciuta dal router.

Se la base cambia prima del primo invio, insert-base-changed e nessuna richiesta. Se cambia dopo l'invio, una ricevuta valida rimane una conferma **storica**, non un nuovo snapshot corrente: getProposal mostra canApply false e applyConfirmed restituisce insert-base-changed. Si mantengono sia il dato più recente sia la bozza custodita; nessuna applicazione parziale o automatica. Cambio contesto rende invece obsoleta la risposta, senza esporre proposta o conferma nel nuovo account. Non vengono installate risposte tardive.

### Contratti ancora necessari prima di collegare il controller

Questo è soltanto il primo blocco autorizzato. Il controller manuale oggi modifica state.shifts prima del salvataggio locale e cancella manualEntries al successo. Quel percorso **non** è stato riutilizzato per cloud. Occorreranno interventi separati per:

1. Catturare manualEntries e gli eventuali campi ancora da validare senza modificare anticipatamente lo stato applicativo. Conservare ripresa della bozza, periodo, ID e selezione del giorno.
2. Custodire l'istanza e l'handle nel controller; esporre Verifica esito, annunciare conflitti/errori e preservare focus/scroll/tastiera. Nessuna nuova operazione con ID diverso durante incertezza.
3. Collegare applicazione esplicita e cancellazione dei **soli** valori effettivamente inviati. Se la bozza visibile cambia durante l'attesa, confrontarla prima di pulirla o mostrare completamento: questo supporto non scarta le modifiche successive.
4. Progettare il riallineamento guidato per conflitto o base cambiata dopo commit: rileggere il calendario completo, conservare turni remoti e proposta, rivalidare ID/tipologie/sovrapposizioni e chiedere una nuova conferma prima di un nuovo ID/payload. Nessun secondo salvataggio automatico implementato qui.
5. Integrare uscita/logout/cambio contesto e reload con avviso di possibile commit remoto e percorso di rilettura. Il custode è soltanto in memoria: non promette recupero della bozza o dell'handle dopo reload.

Finché questi percorsi non sono pronti, non abilitarne accesso o completamento UI. Modifica cloud, sessione ordinaria, creazione v81, persistenza IndexedDB e animazioni restano invariati.

### Test scritti e verifiche rimaste

Nuovo tests/cloud-insert-proposal.test.mjs con custode, router e adattatore save reali su trasporto controllato: snapshot completo/additivo su più giorni, preservazione di voci e tipi storici, ordine/ID, notte e durata/date, estremi contigui, giornate intere, conflitti tra bozza/base e fra giorni, duplicati e riferimenti, storico sovrapposto invariato, input e getter, ruoli, revisione, preparazione senza invio, conferma separata da applicazione unica, risposta persa/replay identico, conflitto e rifiuto/rollback dichiarato dal trasporto, base cambiata, doppio clic, logout/account/calendario/backend, leave e risultato tardivo. Controllato nei test che il file non sia collegato al grafo applicativo e che il percorso legacy cloud rimanga negato.

Sono test predisposti: **non eseguiti**. Le risposte perse e i conflitti sono simulati; non sono un nuovo collaudo Data API né una prova di rete fisica/concorrenza PostgreSQL. Non eseguiti test SQL, controlli sintattici, build, server, browser, comandi remoti o creazione di fixture. Nessun commit/push.

Comandi a cura dell'utente:

```powershell
node --test tests/cloud-insert-proposal.test.mjs tests/cloud-edit-proposal.test.mjs tests/cloud-save-adapter.test.mjs tests/persistence-router-save.test.mjs tests/manual-types.test.mjs tests/calendar-permissions.test.mjs tests/cloud-create-bootstrap.test.mjs tests/persistence-contract.test.mjs
node --test
```

Non c'è ancora una prova browser di Inserimento cloud da eseguire: la UI resta disabilitata. Le prove specifiche smartphone/PWA, accessibilità e del futuro controller richiederanno il relativo collegamento autorizzato, senza attribuire loro i risultati positivi della creazione v81.

## 56. Custode nel controller Inserimento — v82, completamento UI bloccato

### Stato precedente e perimetro

L'utente comunica **302 test mirati e 1349 complessivi superati** per il blocco isolato del §55. Questi esiti non verificano il nuovo collegamento. Branch `5.-feature/sviluppo-cloud`, HEAD `7bb7a04f3fd2115eaf1aff37982251017f13d6d9`; preservate le modifiche locali precedenti di custode, test e documentazione. Letti AGENTS, piano, controller Inserimento, custode e contratti interessati, Design System e specifica motion.

Il bootstrap passa al controller una quinta opzione `{cloudBoundary: applicationPersistence}`; i chiamanti locali a quattro argomenti restano compatibili. Il controller importa il custode e mantiene la propria istanza per tutta la proposta. Nessuna modifica al servizio del custode, a SQL, IndexedDB, sessione/Auth, Modifica turno o Crea calendario.

### API tecnica, non collegata ai comandi UI

Il controller espone `cloudInsert` separato dal percorso locale:

- **prepare()** legge la bozza multi giorno interna; non accetta un payload sostitutivo dal chiamante. Richiede la giornata aperta e nessun campo/selezione ancora da aggiungere. Se esistono campi pendenti restituisce insert-entry-fields-pending senza convertirli o cancellarli. Il custode prepara snapshot completo, revisione e handle stabili. Seconda proposta bloccata finché quella custodita non viene gestita esplicitamente.
- **save()/replay()** attraversano il coordinatore e il router esistenti. Doppio clic o richieste concorrenti condividono il task. Esito incerto conserva bozza e handle: replay originale soltanto, nessun nuovo ID o salvataggio automatico.
- **getProposal()/getDraft()/hasUncertainOutcome()** permettono al futuro recupero UI di leggere copie della proposta e della bozza visibile nel solo contesto corrente. Il cambio account/calendario o logout non espone i dati precedenti.
- **readConflict()** richiede conflitto certo, coalesca letture concorrenti e legge lo snapshot completo tramite il contratto di persistenza. Verifica contesto e metadati/revisione aggiornata prima di restituire un confronto con snapshot, submittedDraft e visibleDraft. La lettura non modifica dati, revisione, campi o bozza, non alloca un ID e non risalva. Il risultato è materiale di confronto, non una capability di conferma; un futuro percorso di accettazione dovrà rivalidare contesto/revisione/bozza e conflitti.
- **leave()** è un confine tecnico esplicito che invalida i callback e dimentica il tentativo; restituisce mayHaveCommitted. Non annulla una richiesta inviata, non fa rollback remoto e non viene agganciato qui a un comando generico di scarto.

### Ricevuta e conservazione della bozza

Nessuna mutazione anticipata di state.shifts come nel ramo locale. Su ricevuta valida e contesto ancora corrente, il controller chiama applyConfirmed del custode: turni e revisione si aggiornano una sola volta. Se la base è cambiata, la ricevuta resta confirmed ma il risultato espone applied:false e applicationError:insert-base-changed; nessun turno nuovo o remoto viene sovrascritto e la bozza resta intera. Le risposte di un altro contesto vengono scartate, senza applicazione né pulizia dei campi.

Dopo applicazione vengono rimosse da manualEntries soltanto le voci con **stessa data, stesso ID e identico contenuto** rispetto alla bozza inviata. Voci aggiunte o modificate dopo la preparazione, campi orari, selezione, periodo e giornata visibile restano disponibili; non si azzera manualEntries indiscriminatamente. Un replay di una conferma già applicata non ripete neppure questa pulizia. Liste bozza/salvati della giornata si aggiornano senza showDay o cambio di schermata: campi e focus su di essi restano stabili. Il risultato distingue remainingDraft e fieldsPending.

Se una voce già inviata viene modificata in memoria mantenendo lo stesso ID, non viene cancellata in silenzio: non è automaticamente una nuova aggiunta valida. Prima di un ulteriore tentativo servirà la scelta esplicita sul valore già salvato rispetto a quello visibile, con validazione di identità/sovrapposizioni. Non vengono assegnati ID sostitutivi per aggirare il problema.

Open non ricostruisce campi o vista mentre conserva una proposta o valori successivi pendenti. resetTransientState rifiuta lo scarto generico nello stesso contesto con tentativo/proposta pendente; startManual non riavvia il periodo scartando una proposta custodita. Un cambio forzato di contesto può invece ripulire i dati precedenti, invalidando epoch e custode. Il normale clear applicativo già esistente azzera l'identità attiva prima di resettare i controller: il vecchio contesto non viene trattenuto nell'account nuovo.

### Perché Completa inserimento resta bloccato

Non sono stati aggiunti pulsanti o annunci UI di recupero. Restano necessari **Verifica esito visibile**, accettazione esplicita del riallineamento con rivalidazione dello snapshot, scelta sui valori divergenti e uscita con avviso di possibile commit/handle perso al reload. La lettura tecnica di confronto non sostituisce questi percorsi.

L'app conserva la guardia che impedisce di aprire Inserimento nel cloud. Inoltre completeManual rifiuta il completamento anche se invocato direttamente su un controller cloud, con un contesto cloud precedente ancora custodito o durante invalidazione della sessione: nessuna caduta nel salvatore locale. Non passa alla schermata Completamento né avvia motion per il salvataggio tecnico. Il percorso locale di completamento, Modifica cloud e Crea cloud restano invariati. Il bottone nel pannello cloud non diventa un comando utilizzabile.

Logout/cambio account/calendario sono protetti a livello di contesto e risposte tardive. Questo non dichiara implementata l'uscita **UI** con tentativo incerto per Inserimento: proprio tale mancanza impedisce l'attivazione. I tentativi rimangono in memoria; reload/processo terminato non hanno recupero duraturo. Non attribuire a questa integrazione il contratto di conservazione permanente delle bozze.

### Cache, test scritti e risultati da confermare

Il custode entra nel grafo tramite manual.js: cache **turni-gloria-v82**, **61 risorse precache**. Aggiunto soltanto cloud-insert-proposal.js; rete-prima/fallback, attivazione differita, esclusioni Auth/API/recovery e animazioni approvate invariati. Aggiornata l'aspettativa del Service Worker e sostituita nel test del custode la precedente richiesta di assenza dal grafo con le guardie di composizione senza abilitazione UI.

Esteso tests/manual-types.test.mjs con controller, custode, router e adattatore reali su trasporto controllato: bozza multi giorno/notte, preservazione dei turni salvati, campi e focus, open/reset, conferma/applicazione unica, incertezza/replay identico, doppio clic, nuove voci durante l'attesa, lettura di conflitto senza installazione/nuovo ID, baseline aggiornata, logout/account/calendario/leave, lettura obsoleta, ruolo viewer e completamento ancora bloccato. Le regressioni locali e degli altri flussi restano nelle suite esistenti. Non dichiarato collaudo Data API di questo controller.

Test scritti **senza eseguirli**; nessuna build, controllo sintattico, server, browser, comando remoto o fixture avviati. Nessun commit/push. Comandi per l'utente:

```powershell
node --test tests/manual-types.test.mjs tests/cloud-insert-proposal.test.mjs tests/cloud-edit-proposal.test.mjs tests/persistence-router-save.test.mjs tests/calendar-selector.test.mjs tests/cloud-create-bootstrap.test.mjs tests/persistence-contract.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Non c'è ancora un flusso Inserimento cloud da collaudare normalmente nel browser: resta disabilitato. Le future prove di UI, focus nativo, tastiera mobile, screen reader e PWA richiedono il successivo incarico di recupero/uscita e la relativa attivazione separata.

## 57. UI Verifica esito Inserimento — v83, completamento ancora bloccato

### Stato e perimetro

L'utente comunica **494 test mirati e 1361 complessivi superati** per la v82. Branch `5.-feature/sviluppo-cloud`, HEAD `7bb7a04f3fd2115eaf1aff37982251017f13d6d9`; stato Git verificato e modifiche locali precedenti preservate. Consultati AGENTS, §56, controller/custode, router, dialoghi, Design System e specifica motion. Nessuna modifica a SQL, IndexedDB, custode, writer, Modifica o creazione calendari.

Implementata soltanto la presentazione/uscita sicura del recupero di un tentativo di Inserimento già esistente. **Non abilitati né l'ingresso normale in Inserimento cloud né Completa inserimento**. Nessun comando UI crea il primo tentativo o invia un nuovo payload: la UI è predisposta per gli stati che oggi si ottengono solo dal percorso tecnico del controller. Il riallineamento dopo conflitto rimane da completare.

### Riepilogo e replay

Nuovo manualCloudOutcome prima di manualStepViewport, fuori dalle copie animate. Titolo focalizzabile, supporting text con role status/live polite/atomic e bottone **Verifica esito** disponibile soltanto per status uncertain nel contesto corrente. La sincronizzazione non riscrive il messaggio se invariato, evitando annunci ripetuti. Il riepilogo distingue richiesta in corso, incertezza, conferma applicata, conferma con base cambiata, conflitto/rifiuto e handle perso.

Il click chiama soltanto il replay del custode già integrato: stesso handle, ID operazione, revisione e corpo serializzato. Nessun prepare dal bottone. Task del controller e stato disabilitato deduplicano clic e replay concorrenti. Completa resta disabilitato a livello di controllo e guardia del gestore; non viene aggirato dalle nuove eccezioni ai permessi degli eventi. Le eccezioni della UI sono limitate al riepilogo, a Indietro/uscita e ai campi orari del recupero, senza consentire Inizia/Avanti/Aggiungi/Completa come nuovo flusso cloud.

Dopo ricevuta valida si riusa l'applicazione unica v82: turni e revisione aggiornati solo nel contesto corrente e con base coerente. Dalla bozza vengono rimosse esclusivamente le voci inviate ancora identiche nella medesima data. Campi e modifiche successive restano disponibili; nessuna schermata Completamento automatica. Se la base è cambiata, si comunica il commit storico senza applicare lo snapshot o cancellare la bozza. Se il replay rimane incerto, il recupero resta sul tentativo originale; su conflitto certo si mantiene la bozza senza inviare un'altra operazione e senza fingere disponibile il riallineamento UI.

Se il click aveva il focus sul bottone, la verifica lo porta al titolo stabile. Un nuovo errore incerto lo restituisce al bottone quando ancora disponibile; dopo conferma rimane sul riepilogo. Non si sposta il focus se nel frattempo è passato a un altro controllo, né lo si ripristina nel vecchio contesto dopo logout/account cambiato. Nessuna dipendenza dal completamento di motion.

### Indietro, uscita e contesto

Indietro, durante invio/incertezza o altro stato da recuperare, mostra un warning senza consumare i campi o riavviare la preparazione. Le navigazioni fuori dal pannello e il cambio calendario usano la conferma specifica del controller prima dello scarto generico. Login/cambio account e logout attraversano la stessa conferma; Resta e verifica conserva proposta e campi. Un refresh di sessione in background viene rinviato quando perderebbe una proposta custodita. La scadenza reale o un cambio account esterno restano confini forti con invalidazione/pulizia e nessuna pubblicazione tardiva.

Uscita accettata: messaggio esplicito di possibile salvataggio già avvenuto, perdita di bozza/handle in memoria e assenza di annullamento della richiesta remota. Il controller invalida l'epoch e dimentica il tentativo; non prepara un sostituto. Dopo handle perso, prepare tecnico è bloccato con insert-reload-required e il riepilogo propone **Ricarica per rileggere il calendario**. Il comando esegue soltanto un reload dopo l'eventuale conferma: il normale login/restore rileggerà lo stato. Non usa il reload per reinviare dati né promette una riconciliazione duratura dell'operazione.

beforeunload richiede l'avviso nativo quando si perderebbe una proposta: testo e disponibilità del prompt sono del browser. pagehide con persisted conserva il tentativo per un ritorno in memoria; una chiusura non persistita lo invalida e segnala la possibile esecuzione remota. pageshow risincronizza. Il browser può terminare la pagina senza eventi: nessun affidamento a questa guardia per garantire la persistenza della bozza. Non sono stati aggiunti storage persistenti per handle o payload.

Le conferme e i warning riusano il dialogo W-D approvato (specifica §8.11, Material Web `86a9ab8b346eb38c333f1fa81d870ef52587fc12`), senza cambiare coreografia, blur o parametri. Shared Axis X, percorsi locali e animazioni esistenti rimangono invariati.

### Cache e test da eseguire

Cache **turni-gloria-v83**, sempre **61 risorse precache**: modificati HTML, controller e app, nessun nuovo modulo. Strategia rete-prima/offline, attivazione differita ed esclusioni Auth/API/recovery conservate.

Esteso tests/manual-types.test.mjs con click reali sul bottone nel DOM controllato e controller/custode/router/adattatore reali: solo replay identico, doppio clic, richiesta persa ripetuta, conferma/applicazione unica, campi conservati, focus, Indietro, annullamento/accettazione dell'uscita, beforeunload/pagehide/pageshow controllati e logout durante replay. Le regressioni v82 continuano a coprire bozza multi giorno, nuove voci, conflitto, ruolo, cambio contesto e risposte tardive. Aggiornata l'aspettativa cache nel test SW. Questi sono test scritti, **non eseguiti**: non sono un collaudo browser, screen reader, PWA o guasto fisico di rete.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-insert-proposal.test.mjs tests/calendar-selector.test.mjs tests/authentication-lifecycle.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/cloud-create-bootstrap.test.mjs tests/calendar-permissions.test.mjs tests/dialog.test.mjs tests/persistence-contract.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Nessun test, build, controllo sintattico, server, browser, comando remoto o fixture avviati dall'assistente. Nessun commit/push. Prima dell'attivazione occorrono ancora il riallineamento UI con nuova proposta esplicitamente confermata e la verifica completa dei percorsi; l'esistenza di Verifica esito non autorizza il primo invio o Completa cloud. Le prove reali di accessibilità, focus nativo, tastiera mobile e PWA restano aperte.

### Allineamento del test statico di navigazione v75/v83

L'utente segnala un fallimento nel test «v75 audit: ordinary Auth and navigation use cloud draft guard without opening global write permissions». La regex attendeva ancora l'accesso diretto leaving.cloudEdit; la v83 seleziona invece cloudInsert o cloudEdit in cloudRecovery, quindi applica la conferma comune. Anche l'asserzione successiva sul cambio calendario attendeva il vecchio accesso diretto a controller.cloudEdit.

Aggiornate entrambe le aspettative in tests/manual-types.test.mjs: verifica circoscritta alle funzioni di navigazione e cambio calendario, selezione di entrambi i recuperi e conferma obbligatoria prima di proseguire. Conservate le asserzioni su Auth, canWrite e assenza di scritture globali; aggiunta quella sulla conferma Inserimento in Auth. Nessuna modifica applicativa, UI o cache. Test non eseguiti: rilanciare `node --test tests/manual-types.test.mjs`, poi `node --test`. Nessun commit/push.

## 58. Riallineamento UI Inserimento dopo conflitto certo — v84

### Stato precedente e perimetro

Esiti comunicati dall'utente per v83: **172 test mirati e 1367 complessivi superati**. Branch `5.-feature/sviluppo-cloud`, HEAD `7bb7a04f3fd2115eaf1aff37982251017f13d6d9`; working tree verificato e modifiche locali precedenti conservate. Letti AGENTS, §§55–57, controller, custode, router, riallineamento Modifica, Design System e specifica motion.

Implementato soltanto Riallinea proposta dopo un **conflitto certo**. **Completa inserimento cloud e il normale ingresso in Inserimento restano bloccati**; nessun primo invio o secondo salvataggio automatico abilitati. Modifica cloud, Crea, SQL, Auth e IndexedDB invariati. Il recupero si applica al tentativo già presente nel controller tecnico.

### Contratto del custode

Il costruttore additivo del §55 è riusato da prepare e dal confronto: nessuna seconda implementazione delle regole. Nuove API reviewConflict(snapshot,draft), confirmConflict(review) e cancelConflict(review). Il controller fornisce lo snapshot appena riletto e la bozza **visibile corrente**, così modifiche esplicite dopo il rifiuto non vengono sostituite dalla vecchia proposta.

reviewConflict richiede status conflict, contesto e base caricata ancora validi. Copia i dati, controlla identità/revisione remota maggiore e costruisce la proposta additiva contro quella base: ID, riferimenti, tipi attivi, intervalli/notturni e sovrapposizioni sono rivalidati. Non alloca un ID operazione, non installa lo snapshot e non scrive. Il risultato pubblico è detached e contiene base, latest, draft, eventuale problema e un token di review opaco. Ogni nuova review invalida quella precedente; il token privato trattiene copie reali e non si fida di oggetti modificati dall'interfaccia.

confirmConflict richiede lo stesso conflitto, base e contesto, un token corrente e una proposta valida. Chiama cloudSave.prepareSaveAttempt sulla revisione remota e richiede un ID diverso da quello rifiutato. Solo dopo preparazione riuscita adotta nello stato la **base letta** (turni, tipologie e revisione remoti), conservando la proposta nel nuovo custode. Non installa i turni della bozza e non chiama save. Il nuovo stato è prepared; occorrerà un successivo invio esplicito, che la UI di completamento non permette ancora. Riuso ID, validazione fallita o contesto/base cambiati non causano adozione parziale.

cancelConflict invalida soltanto il token: nessuna modifica a bozza, campi, base, revisione o tentativo rifiutato. In uncertain nessuna review/nuovo tentativo è ammessa: resta Verifica esito con lo stesso corpo del primo invio.

### Confronto e modifica della bozza

Nuovo bottone **Riallinea proposta**, visibile soltanto con status conflict e non durante incertezza. Il controller riusa readConflict per la lettura aggiornata e presenta il confronto nel dialogo generale:

- Base caricata, stato ora sul server e bozza proposta, distinti per data.
- Giorni con aggiunte della bozza o differenze visibili fra base e remoto; una revisione avanzata per un altro giorno compare nel confronto, senza elencare tutti i turni invariati.
- Sigla/descrizione, orari oppure giornata intera e data finale dei notturni. Nessun token, payload di trasporto, errore server grezzo o identificativo operazione mostrati.
- Messaggio esplicito che la conferma prepara soltanto e che eventuali campi non ancora aggiunti non fanno parte del payload. Campi, periodo, selezione e bozza visibile non vengono svuotati.

Annulla conserva tutto e riporta il focus al comando se ancora appropriato. Conferma verifica nuovamente contesto e fingerprint di bozza/campi, poi chiama confirmConflict: nuovo ID, nuova revisione, nessun invio. Se i campi cambiano durante lettura/conferma, il confronto è scartato e va riletto. Le letture/clic concorrenti vengono coalescati; logout, cambio account/calendario, uscita o callback obsoleto non installano la review né spostano il focus nel vecchio contesto.

### Collisioni e permessi limitati

Una collisione con un turno remoto o con un'altra voce della bozza produce un warning con intervalli coinvolti e confronto; non viene offerto il pulsante di conferma. Nessun turno remoto viene rimosso, spostato o accorciato, nessun ID turno è sostituito automaticamente e la bozza resta intatta. Anche ID già presenti e tipologie non più disponibili bloccano la preparazione invece di essere risolti silenziosamente.

Solo nello stato conflict diventano utilizzabili i controlli locali della bozza: rimuovere una voce in preparazione, scegliere tipo/modalità/orari, aggiungerla nuovamente e navigare fra le giornate del periodo. Aggiungi è disponibile anche per una giornata intera, così non dipende dal completamento dell'ultimo giorno. Non si può tornare alla Preparazione dal primo giorno scartando il tentativo; l'uscita mantiene la conferma esistente. Questi controlli modificano soltanto manualEntries, non turni remoti o revisione; canWrite e gli altri comandi cloud non vengono estesi. In uncertain tali permessi non sono concessi: non si trasforma il tentativo originale in un altro payload.

Dopo la correzione esplicita, Riallinea rilegge e rivalida. Le tipologie incompatibili non vengono convertite in un'altra versione; se non esiste una proposta valida si può restare conservando i valori o uscire consapevolmente e rileggere il calendario. L'editor generale delle tipologie cloud non viene introdotto qui.

### Focus, motion e limiti

Il riepilogo resta fuori dalle copie motion. Comando, warning e conferma riusano il dialogo W-D (§8.11, Material Web `86a9ab8b346eb38c333f1fa81d870ef52587fc12`), con testo pre-line già supportato e scorrimento del dialogo esistente. Nessuna nuova durata, curva o animazione; non si passa alla schermata Completamento. Il focus usa il titolo stabile durante la lettura e torna al comando soltanto se ancora visibile, coerente e non spostato dall'utente. Annunci statici e campi non dipendono dalla fine di motion.

La lettura e il futuro salvataggio non sono una sola transazione: un aggiornamento remoto dopo il confronto sarà rilevato dalla revisione attesa della RPC al successivo invio. Non si promette un lock mantenuto nel browser. Nessun recupero persistente dell'handle al reload; continuano a valere le guardie di uscita v83. Restano da valutare i percorsi completi e l'eventuale divergenza fra nuova proposta preparata e modifiche ulteriori prima dell'attivazione di Completa.

### Verifiche predisposte

Cache **turni-gloria-v84**, sempre **61 risorse**: HTML, controller e custode già nel grafo modificati, nessun modulo nuovo. Strategia cache/attivazione e confini Auth/API/recovery invariati.

Test SQL/Data API non modificati né eseguiti. Nuovi test in cloud-insert-proposal.test.mjs per review/cancel/confirm, token detached, nuovo ID senza invio, successivo invio solo esplicito, collisioni/ID/tipologie, incertezza e base/account cambiati. Nuovi casi manual-types.test.mjs con controller, custode, router e adattatore reali su trasporto controllato: confronto multi giorno/notte, annullamento, nuova proposta, collisione remota e correzione esplicita della bozza, nessun secondo invio, doppio clic, campi cambiati e letture/conferme obsolete. Aggiornata l'aspettativa cache nel test SW. Questi casi non sono esiti già verificati.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-insert-proposal.test.mjs tests/cloud-edit-proposal.test.mjs tests/persistence-router-save.test.mjs tests/calendar-selector.test.mjs tests/cloud-create-bootstrap.test.mjs tests/calendar-permissions.test.mjs tests/dialog.test.mjs tests/persistence-contract.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

**Nessun test eseguito**, neppure mirato/sintattico; nessuna build, server, browser, comando remoto o fixture avviati. Nessun commit/push. Focus nativo, leggibilità del confronto su smartphone, tastiera, screen reader e PWA installata restano verifiche reali aperte; non esiste ancora un primo invio normale Inserimento cloud da provare nel browser.

## 59. Audit completo Inserimento cloud — v85, attivazione rinviata

Esiti comunicati dall'utente per v84: **527 test mirati e 1379 complessivi superati**. Non costituiscono verifica delle modifiche v85. Branch controllato `5.-feature/sviluppo-cloud`, HEAD `7bb7a04f3fd2115eaf1aff37982251017f13d6d9`; tutte le modifiche locali precedenti conservate.

### Audit statico del percorso

| Passaggio | Contratto riscontrato nel codice | Limite |
| --- | --- | --- |
| Bozza multi giorno e turni esistenti | Il custode aggiunge nuovi ID allo snapshot completo conservando vecchie voci e ordine; controlla riferimenti attivi e sovrapposizioni delle aggiunte. | Nessun merge cieco di una revisione nuova. |
| Notturni | Riusa getShiftInterval/findShiftConflicts, rollover e intervalli semiaperti, anche fra giornate adiacenti. | Le collisioni impediscono la preparazione, senza eliminare turni remoti. |
| Permessi | Prepare richiede owner/editor, calendario selezionato e revisione valida; router e provider legano il tentativo a sessione e contesto. | Lettore, navigazione normale Inserimento e Completa rimangono bloccati. |
| Preparazione e invio | Payload privato, revisione e ID stabili; doppio clic condivide il task. | Scoperta divergenza fra bozza preparata e valori visibili: corretta la guardia tecnica descritta sotto. |
| Conferma | Ricevuta corrente prima di applyConfirmed, confronto con la base e applicazione unica. Pulizia solo per data, ID e contenuto ancora identici; nuove voci e campi restano. | Il controller tecnico resta nell'editor: manca il collegamento UI di completamento/ritorno al calendario cloud. |
| Conflitto certo | Lettura aggiornata, confronto e conferma esplicita preparano un nuovo ID contro la nuova revisione; nessun invio automatico. | Una successiva modifica deve essere confrontata con questa nuova proposta prima dell'invio. |
| Esito incerto | Solo replay dello stesso ID e payload; nuove modifiche visibili non entrano nel tentativo originale. | Handle in memoria, non recuperabile dopo reload. |
| Uscita e contesto | Guardie di bozza, conferma di uscita, avviso nativo; cambio account/calendario/logout invalida pubblicazione tardiva. | L'uscita non annulla un possibile commit remoto: occorre rileggere il calendario prima di modificare ancora. |

### Correzione circoscritta e blocco residuo

Prima dell'audit sendCloudInsert poteva inviare una proposta prepared mentre manualEntries o campi erano cambiati. Non è un errore del custode isolato: esso custodisce intenzionalmente una copia immutabile e non conosce il DOM. Il controller ora rifiuta l'invio iniziale con **insert-proposal-diverged**, senza rete, nuovi ID, mutazioni o perdita della bozza. Confronto conservativo per contenuto/ordine e campi pendenti, ripetuto al confine del coordinatore. Il riepilogo esistente spiega il blocco quando l'invio viene richiesto; non sposta il focus. Replay incerto e applicazione di ricevute già confermate sono esclusi da questa guardia: devono verificare il tentativo storico, non i valori attuali.

**Completa inserimento cloud NON abilitato.** Non aggiunta alcuna eccezione alle guardie app/permessi. Prima dell'attivazione servono una scelta UI esplicita per rivedere/ripristinare la proposta divergente senza sovrascritture silenziose e il collegamento del completamento cloud al ritorno al calendario, conservando eventuali modifiche successive. Il supporto tecnico e i recuperi esistenti non equivalgono a quel percorso verticale. Modifica cloud, Crea, IndexedDB, SQL e sessione invariati.

### Test predisposti e verifiche residue

Nuovi casi in manual-types.test.mjs attraversano controller, custode, router e adattatore: campi cambiati prima dell'invio, nuove voci dopo preparazione, nessuna richiesta/nuovo ID, conservazione bozza/stato/focus e Completa disabilitato. Il caso di campi modificati durante l'invio ora usa una RPC controllata: la modifica avviene realmente dopo dispatch. Rafforzato il replay incerto con campi successivi conservati e corpo identico. Restano i casi esistenti su conflitti, ruoli, notturni, doppio clic, context change e regressione locale. Test scritti **senza eseguirli**; nessuna build, controllo sintattico, server, browser o operazione remota.

Cache **turni-gloria-v85**, sempre **61 risorse**, sola variazione del controller distribuito; strategia SW invariata. Nessun nuovo profilo motion: supporting text statico e dialoghi esistenti.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-insert-proposal.test.mjs tests/persistence-router-save.test.mjs tests/calendar-selector.test.mjs tests/calendar-permissions.test.mjs tests/service-worker.test.mjs
node --test
```

### Procedura browser sintetica, limitata al comando ancora bloccato

1. Dopo eventuale pubblicazione a cura dell'utente, accedere su turni-dev con account sintetico e creare tramite UI un calendario vuoto chiamato `Collaudo creazione UI v81 audit-inserimento-85`. Annotare solo ID calendario, proprietario e nome per la pulizia; nessuna credenziale.
2. Aprirlo e verificare che Aggiungi/Inserimento cloud non avvii un flusso scrivibile. Ripetere su un calendario sintetico già condiviso con ruolo lettore, se disponibile: nessun comando di inserimento utilizzabile. Non creare condivisioni o dati reali solo per questa prova.
3. Ricaricare e verificare che il calendario sia vuoto, revisione zero; Modifica e Crea restano oggetto delle procedure già documentate. Non aggirare le guardie tramite console e non attribuire questa prova a successo/replay dell'inserimento, ancora non attivato.
4. Rimuovere soltanto il calendario appena creato mediante la procedura SQL protetta del §54, con ID, proprietario e nome esatti; essa richiede revisione zero, nessun turno/membro/invito e la sola ricevuta di creazione. Se un conteggio differisce, fermarsi senza ampliare la cancellazione. Verificare assenza di calendario e sole righe correlate della fixture; conservare account e dati preesistenti.

Il percorso browser di salvataggio multi giorno, focus nativo, tastiera, screen reader, PWA e prove di rete reale restano aperti fino all'attivazione sicura. Nessuna prova reale eseguita dall'assistente, nessuna fixture creata.

## 60. Scelta UI sulla divergenza Inserimento — v86

L'utente comunica **431 test mirati e 1381 complessivi superati** per v85. Branch e HEAD verificati: `5.-feature/sviluppo-cloud`, `7bb7a04f3fd2115eaf1aff37982251017f13d6d9`. Modifiche locali preesistenti conservate. Nuovo intervento limitato alla scelta tra tentativo prepared e bozza/campi successivi; **Completa inserimento cloud resta disabilitato**, manca ancora il collegamento al ritorno al calendario. IndexedDB, Modifica, Crea, SQL e Auth invariati.

### Contratto e presentazione

Nel riepilogo esistente compaiono **Ripristina tentativo preparato** e **Rivedi con i valori correnti**, soltanto con divergenza, contesto corrente e tentativo prepared mai inviato. Il dialogo di conferma elenca separatamente tutte le voci preparate, la bozza corrente e i campi non ancora aggiunti, con data, tipologia e data finale dei notturni. Nessun invio, token o dato di trasporto mostrato. Annulla/Esc conserva entrambe le versioni.

- Ripristino confermato: mantiene ID/payload del tentativo originale, sostituisce la sola bozza di tutte le giornate con le sue voci e azzera i campi non aggiunti. Il messaggio avvisa esplicitamente che le modifiche successive saranno scartate. Nessun turno remoto viene rimosso; nessuna richiesta parte.
- Revisione confermata: mantiene la bozza visibile e, se esistono campi pendenti, li valida come nuova voce esplicita nella giornata corrente prima di preparare. Occorrono tipologia selezionata e intervallo valido; campi incompleti o collisioni conservano entrambe le versioni e producono un messaggio recuperabile. Il custode rivalida lo snapshot completo additivo con le regole esistenti, sostituisce soltanto un tentativo **mai inviato** e richiede un ID diverso. Su fallimento conserva il precedente. Una voce proveniente dai campi viene aggiunta alla bozza solo dopo preparazione riuscita; orari visibili rimangono disponibili con baseline aggiornata, senza duplicazione implicita.
- Incertezza: nessuna scelta o nuovo ID ammessi. Resta Verifica esito con il tentativo originale, anche se sono cambiate bozza e campi. Conflitto certo continua a usare il proprio percorso Riallinea; non viene aggirato da revisePrepared.

Nuovo metodo privato di servizio revisePrepared(draft), senza rete, con controlli su sent/status/base/contesto e copie isolate. getProposal espone il solo booleano sent per la guardia della UI. Il controller verifica dopo la conferma la stessa operazione, epoch, account/calendario e fingerprint di periodo/bozza/campi: cambi nel frattempo non applicano alcuna scelta. Clic deduplicati, invio/uscita/riallineamento non concorrenti alla scelta. Il focus del comando passa al titolo stabile e torna solo se ancora visibile e corrente; dopo scelta riuscita resta sul riepilogo. Annunci immediati e nessuna dipendenza dalle animazioni.

Le eccezioni ai permessi degli eventi consentono soltanto modifiche della bozza locale in prepared/conflict, mai Completa o nuove scritture generali. Restano guardie cloud, ruoli e protezioni di uscita. Gli handle sono sempre in memoria: reload può perderli senza annullare un commit già inviato. Nessuna nuova persistenza.

### Test e distribuzione

Cache **turni-gloria-v86**, sempre **61 risorse**, nessun nuovo modulo. Nuovi test controller/custode/router/adattatore su confronto multi giorno/notte, annullamento ed Esc, ripristino con ID invariato, revisione con nuovo ID senza invio, campi pendenti trasformati esplicitamente in voce, campi cambiati durante conferma, focus, cambio account/calendario e opzioni assenti durante incertezza. Test isolato del custode su rifiuto di sostituzione invalida e di tentativo già inviato/incerto. **Test scritti senza eseguirli**; nessuna build, controllo sintattico, server, browser, fixture o operazione remota. Nessun commit/push.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-insert-proposal.test.mjs tests/calendar-selector.test.mjs tests/persistence-router-save.test.mjs tests/service-worker.test.mjs
node --test
```

Per la successiva prova reale, dopo attivazione del percorso verticale: usare solo calendario sintetico, preparare una bozza su due giorni con un notturno, introdurre modifiche successive e confrontare le due versioni. Annulla/Esc deve conservarle; Ripristina richiede conferma della sostituzione; Rivedi deve conservare le voci correnti e validare i campi senza inviare. Provare focus/tastiera e contesto cambiato durante conferma. Oggi il primo invio/ingresso normale resta bloccato: non aggirarlo dalla console per dichiarare collaudato questo flusso. Prove native, screen reader, smartphone/PWA e ritorno al calendario restano aperte.

## 61. Esito Inserimento cloud → completamento e ritorno — v87

L'utente comunica **433 test mirati e 1390 complessivi superati** per v86. Controllati branch `5.-feature/sviluppo-cloud`, HEAD `7bb7a04f3fd2115eaf1aff37982251017f13d6d9` e stato Git; modifiche locali conservate. Consultati AGENTS, §§55–60, Design System, specifica motion, controller/custode/router e navigazione/completamento locale. Nessuna modifica a IndexedDB, SQL, Auth, Modifica o Crea cloud.

### Contratto implementato

Collegato soltanto il risultato del percorso tecnico già esistente save/replay: **Completa inserimento cloud e ingresso normale rimangono bloccati**. Nessun bottone ora prepara o invia un primo tentativo. L'abilitazione richiederà ancora un incarico e una verifica separati.

1. Il custode conferma la ricevuta e il contesto; applyConfirmed verifica la base, applica snapshot e revisione una sola volta. Il controller rimuove dalla bozza esclusivamente voci con stessa data, ID e contenuto del tentativo confermato. Nessuna pulizia sui fallimenti o sulle risposte obsolete.
2. Solo la **prima applicazione** può presentare completamento. Dopo rilascio del coordinatore si ricontrollano epoch, sessione/calendario, bozza e campi. Occorrono editor ancora visibile e pannello Inserimento attivo. Un aggiornamento di campi/bozza avvenuto durante l'attesa, o fra applicazione e presentazione, resta accessibile e impedisce il completamento.
3. Senza residui, si seleziona l'ultima data inviata (data iniziale del turno, non fine del notturno), aggiornando mese/anno come nel completamento locale; si mostra manualFinish e si porta il focus a Torna al calendario se disponibile e senza dialogo aperto. Annuncio nella live region già esistente. Dati, focus e disponibilità del ritorno non attendono animazioni.
4. Con residui, l'editor resta aperto con riepilogo di conferma; voci nuove/modificate e campi non vengono nascosti o scartati. I controlli della sola bozza rimangono utilizzabili per rivedere le giornate e i valori, senza capacità di salvataggio. Dal primo giorno Indietro spiega la presenza delle modifiche invece di nasconderle nella preparazione bloccata. needsExitConfirmation e beforeunload continuano a proteggerli. La conferma di scarto riguarda soltanto quanto non salvato; non promette di annullare il commit confermato. Nessun nuovo tentativo automatico e nessuna nuova operazione con il pulsante Completa ancora bloccato.
5. Replay della ricevuta già applicata non riscrive dati/revisione, non ripulisce ulteriormente la bozza, non ripete completamento o focus. L'esito del controller espone completed:true soltanto alla prima presentazione; un replay successivo può essere confirmed/applied con completed:false e schermata già mostrata invariata.
6. Errore, conflitto o incertezza non mostrano completamento. Ricevuta storica con base cambiata rimane confirmed ma applied:false: conservazione bozza e rilettura necessaria, nessun successo visivo. Logout, altro account/calendario/provider o uscita invalidano applicazione/presentazione tardiva.

### Ritorno e motion

canReturnToCalendar richiede contesto corrente, ricevuta confirmed già applicata, manualFinish visibile e nessuna bozza/campo pendente. Soltanto in questo caso la guardia eventi consente returnCalendarBtn; non è una capacità generale di scrittura. La navigazione usa reset/uscita esistenti e showCalendar, che renderizza lo stato confermato. Ricontrollo del contesto prima del reset dopo eventuali attese e dopo rilascio del coordinatore prima di assegnare il focus. Ritorno al controllo d'origine quando disponibile; in sua assenza focusCalendarOrigin usa il giorno selezionato, poi il comando Calendario. Corretto il caso precedente senza origine che poteva cercare un openId assente per manualPanel.

Riutilizzato createSharedAxisStepTransition Editor → Completamento del §8.14 motion, profilo Flutter già fissato. Cattura e play avvengono solo per il risultato confermato, fuori dal layout temporaneamente disabilitato dal coordinatore. Nessun nuovo parametro o attesa. Geometria incoerente, movimento ridotto o WAAPI assente mantengono lo stato finale tramite il fallback esistente. Nessuna nuova transizione fra pannelli; editor e animazioni locali invariati.

### Test predisposti e limiti

Estesi i test controllati in manual-types.test.mjs: prima conferma e replay dopo risposta simulata persa, doppio clic, singola applicazione/presentazione, focus e data, errori/conflitti/incertezza senza successo, modifiche residue protette, account/calendario/logout/uscita durante l'attesa. Il test di ritorno compone controller, custode, router e adattatore reali con le funzioni effettive registerPanelTransitions/focusCalendarOrigin lette dall'app, senza eseguirne il bootstrap: DOM, rendering e trasporto sono controllati. Verifica ritorno allo snapshot confermato e focus al giorno selezionato anche senza origine. Non equivale a una prova browser, a un guasto fisico di rete o a un collaudo Data API.

Cache **turni-gloria-v87**, sempre **61 risorse**; nessun nuovo modulo o cambiamento strategia SW. **Test scritti senza eseguirli**; nessuna build, controllo sintattico, server, browser, fixture o comando remoto. Nessun commit/push.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-insert-proposal.test.mjs tests/calendar-selector.test.mjs tests/persistence-router-save.test.mjs tests/service-worker.test.mjs
node --test
```

### Prove manuali ancora necessarie

Dopo futura attivazione autorizzata, usare solo calendario/account sintetici su turni-dev: inserire due giornate con un notturno, confermare una volta, controllare revisione e singola presenza delle voci, completamento e ritorno alla data corretta in Mese/Settimana/Elenco. Provare separatamente modifiche successive durante l'attesa: devono rimanere nell'editor e chiedere conferma all'uscita. Provare conflitto, esito incerto e replay, cambio contesto, tastiera/focus nativo, reduced motion, orientamento, screen reader e PWA installata. Pulizia solo della fixture identificata, senza cancellazioni generiche: la procedura vuota/revisione zero del §54 non va usata su un calendario che contiene turni salvati. Il comando iniziale resta bloccato oggi: nessun bypass in console per attribuire a questa fase una verifica reale non eseguita.

## 62. Audit e attivazione Inserimento cloud — v88

Esiti comunicati dall'utente per v87: **441 test mirati e 1398 complessivi superati**. Branch `5.-feature/sviluppo-cloud`, HEAD `7bb7a04f3fd2115eaf1aff37982251017f13d6d9`, stato Git verificati; conservate tutte le modifiche locali. Consultati AGENTS, piano e contratti precedenti, controller, custode, router, permessi, navigazione, calendario e fonti progettuali. Questo intervento autorizza l'attivazione circoscritta; le descrizioni di disabilitazione dei §§55–61 restano storiche.

### Esito dell'audit e correzioni

| Percorso | Contratto effettivo nella v88 |
| --- | --- |
| Owner/editor | Nuova capacità canInsertCloudShift/canInsertShifts, separata da canWrite, per identità del calendario attivo e revisione sicura incrementabile. Bootstrap abilita esplicitamente solo il controller Inserimento. |
| Lettore e altri comandi | Lettore senza Aggiungi/Completa; guardie del controller e della navigazione anche contro invocazioni dirette. Tipologie, eliminazioni e tutte le mutazioni legacy cloud restano negate; Modifica e Crea conservano le proprie capacità. |
| Ingresso | Aggiungi dal dettaglio di qualsiasi vista e dall'Elenco vuoto conduce a Preparazione; origine e ritorno esistenti. Il contesto cloud viene custodito già all'apertura, non soltanto al prepare: risolto il vuoto nelle guardie di bozza/logout/uscita prima del primo invio. |
| Bozza e validazione | Più giorni, aggiunte a turni già presenti e notturni riusano validateCurrentEntry, getShiftInterval e findShiftConflicts. Lo snapshot completo è additivo, preserva ID/ordine/tipologie dei turni remoti. Riferimenti, durate e sovrapposizioni sono rivalidati dal custode e dal server. |
| Completa | Conferma esplicita prima di prepare/invio. Campi selezionati validi vengono aggiunti alla bozza come nel flusso locale; annullamento conserva la bozza. Campi pendenti senza selezione richiedono correzione, senza esclusione silenziosa. Cattura di contesto e fingerprint prima della conferma; cambi successivi non inviano. |
| Doppio clic | Un task UI per conferma+invio, poi task/coordinatore/custode/router deduplicati. Nessun ID consumato da una conferma annullata. |
| Divergenza | Prepared diverso dai campi/bozza disabilita Completa; restano le due scelte confermate del §60. Nessun payload invisibile inviato. |
| Conflitto | Completa bloccato; Riallinea legge e confronta, conferma prepara nuovo ID/revisione ma non salva. Occorre un successivo Completa e una nuova conferma. Collisioni non cancellano turni remoti. |
| Incertezza | Completa bloccato, solo Verifica esito con ID e payload originali. Nessun nuovo prepare, nuovo ID o salvataggio automatico; handle in memoria. |
| Conferma e residui | Applicazione unica e pulizia selettiva del §61. Senza residui completamento e ritorno; con residui editor aperto e uscita protetta. Risolto il blocco del successivo tentativo: prepareNext accetta soltanto un precedente confirmed/applied, prepara contro lo stato aggiornato e con altro ID dopo un'altra conferma esplicita. Non può sostituire un tentativo incerto. |
| Logout/account/calendario | Contesto/epoch e ruolo ricontrollati; invalidazione sopprime risposte tardive. Uscita/rinnovo della sessione attraversano le guardie già esistenti. leave non segnala più come incerto un tentativo già applicato: corretto il falso obbligo di reload dopo un successo noto. |
| Focus e motion | Ritorno contestuale del §61, conferme W-D, Shared Axis X esistenti. Focus agli errori/riepilogo solo se apparteneva al comando e non è passato altrove; nessuna attesa dell'animazione. |

**Stato effettivo: Inserimento cloud abilitato nel bootstrap applicativo per owner/editor.** Non attivate scritture generali del router; SQL e JWT ordinari invariati. Il costruttore isolato mantiene enableCloudInsert:false di default per chiamanti non esplicitamente integrati, mentre app.js passa true. Non introdotti storage di bozze/handle, nuove dipendenze o nuovi parametri motion. Un rifiuto certo conserva bozza/campi e offre uscita/rilettura protetta; non viene reinviato automaticamente. Una ricevuta confermata ma non applicabile a una base cambiata richiede rilettura, senza sovrascriverla.

### Test scritti, non eseguiti

Estesi manual-types (UI/controller/custode/router/adattatore e funzioni reali di navigazione su DOM/trasporto controllati): ingresso owner/editor e blocco lettore, conferma/cancellazione, bozza protetta prima del prepare, doppio clic, notturno e turno esistente preservato, incertezza/replay identico, riallineamento senza invio automatico, residui salvati solo con altro consenso/ID e cambio account durante conferma. Restano le coperture precedenti su errori, letture obsolete, logout/calendario, focus, ritorno e IndexedDB. Aggiunti test del prepareNext e leave dopo applicazione, capacità dei ruoli e pulsanti del dettaglio/Elenco vuoto. Aggiornata l'asserzione statica che imponeva la vecchia guardia globale: ora controlla la specifica eccezione Inserimento senza allargare edit/config.

Cache **turni-gloria-v88**, **61 risorse**; nessun nuovo modulo. Nuovi test, build e controlli sintattici **non eseguiti**. Nessun server/browser, comando remoto, fixture, commit o push avviato dall'assistente. Nessun collaudo Data API aggiuntivo dichiarato.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-insert-proposal.test.mjs tests/calendar-permissions.test.mjs tests/calendar-selector.test.mjs tests/persistence-router-save.test.mjs tests/service-worker.test.mjs
node --test
```

### Prova browser con sola fixture sintetica

1. Dopo test e futura pubblicazione a cura dell'utente, accedere con account sintetico sul client di sviluppo. Creare un calendario nuovo chiamato esattamente **Collaudo inserimento UI v88 001**, annotandone UUID e proprietario sintetico. Non usare calendari personali, condivisi o preesistenti. Revisione iniziale zero; tipologie standard.
2. Scegliere 1 dicembre 2026 → Aggiungi → Preparazione → Giornata. Aggiungere un turno 22:00–06:00, passare al 2 dicembre e aggiungere 08:00–10:00. Provare Completa → Annulla: bozza intatta, calendario ancora vuoto. Poi Completa → conferma; attendere esito, non animazione: revisione 1, due voci, notturno con fine 2 dicembre, completamento e Torna al calendario. Controllare focus e stessa vista/data; reload conserva i turni senza duplicati.
3. Sullo stesso calendario aprire Aggiungi per il 3 dicembre e aggiungere 12:00–14:00, quindi confermare. Atteso revisione 2, tre voci totali; le prime due intatte. Provare doppio clic sulla conferma solo in questo flusso sintetico: nessuna duplicazione. Annotare i tre ID turno e le due revisioni dai dati sintetici, senza header, JWT o schermate con credenziali.
4. Verificare ingresso da Mese/Settimana/Elenco e ritorno; in un Elenco vuoto Aggiungi deve essere disponibile per owner/editor. Per editor/lettore usare solo una fixture condivisa separata già predisposta, se disponibile: qui non si introducono condivisioni UI. Non dichiarare quei ruoli provati con l'account proprietario.
5. Se si presenta un conflitto certo, Riallinea deve mostrare il confronto e richiedere un successivo consenso prima dell'invio. Con incertezza, usare soltanto Verifica esito: non ricreare la bozza né cambiare account per ritentare. Offline prima dell'invio non dimostra una risposta persa dopo commit. Verificare separatamente modifiche durante l'attesa, uscita annullata, logout, tastiera/focus, annunci screen reader, reduced motion e PWA: registrare solo i casi davvero ottenuti. Queste prove aggiuntive possono cambiare conteggi/revisioni della fixture: in tal caso non usare la pulizia standard sotto senza riesame.

### Pulizia circoscritta della prova standard

Solo per il calendario nuovo dei passi 1–3, non condiviso, revisione **2**, esattamente tre turni sintetici, una ricevuta create-calendar e due save-calendar. In SQL Editor di **turni-dev**, l'amministratore serve esclusivamente alla pulizia, non al collaudo dei permessi. Sostituire calendario, proprietario e i tre ID esatti. Non usare il codice su dati diversi e non togliere le guardie per aggirare un errore. Nessuna cancellazione di account/profili o per prefisso globale.

```sql
begin;
do $$
declare
  fixture uuid := '00000000-0000-0000-0000-000000000000'; -- UUID calendario sintetico
  owner_fixture uuid := '00000000-0000-0000-0000-000000000000'; -- UUID proprietario sintetico
  shift_ids text[] := array['SOSTITUIRE-1','SOSTITUIRE-2','SOSTITUIRE-3'];
begin
  if fixture='00000000-0000-0000-0000-000000000000'::uuid
    or owner_fixture='00000000-0000-0000-0000-000000000000'::uuid
    or exists(select 1 from unnest(shift_ids) s where s like 'SOSTITUIRE%')
    or cardinality(shift_ids)<>3 or (select count(distinct s) from unnest(shift_ids) s)<>3 then
    raise exception 'Sostituire tutti gli identificativi della sola fixture';
  end if;
  perform 1 from public.calendars where id=fixture and owner_id=owner_fixture
    and name='Collaudo inserimento UI v88 001' and revision=2 and deleted_at is null for update;
  if not found then raise exception 'Fixture non corrispondente'; end if;
  if exists(select 1 from public.calendar_members where calendar_id=fixture)
    or exists(select 1 from public.calendar_invitations where calendar_id=fixture)
    or (select count(*) from public.shifts where calendar_id=fixture)<>3
    or exists(select 1 from public.shifts where calendar_id=fixture and not(id=any(shift_ids)))
    or (select count(*) from public.operation_receipts where calendar_id=fixture)<>3
    or (select count(*) from public.operation_receipts where calendar_id=fixture
        and actor_id=owner_fixture and operation_kind='create-calendar')<>1
    or (select count(*) from public.operation_receipts where calendar_id=fixture
        and actor_id=owner_fixture and operation_kind='save-calendar')<>2 then
    raise exception 'Conteggi, autori o dati diversi dalla prova standard: fermarsi';
  end if;
  delete from public.shifts where calendar_id=fixture and id=any(shift_ids);
  delete from public.shift_types where calendar_id=fixture;
  delete from public.operation_receipts where calendar_id=fixture and actor_id=owner_fixture;
  delete from public.calendars where id=fixture and owner_id=owner_fixture;
  if exists(select 1 from public.calendars where id=fixture)
    or exists(select 1 from public.shifts where calendar_id=fixture)
    or exists(select 1 from public.shift_types where calendar_id=fixture)
    or exists(select 1 from public.operation_receipts where calendar_id=fixture)
    or exists(select 1 from public.calendar_members where calendar_id=fixture)
    or exists(select 1 from public.calendar_invitations where calendar_id=fixture) then
    raise exception 'Pulizia non completa';
  end if;
end;
$$;
commit;
```

Dopo pulizia, aggiornare elenco/reload e verificare assenza del solo calendario; conservare account e altri calendari. Un errore abortisce la transazione: non ampliare la cancellazione. Non attribuito cleanupComplete:true né alcun esito browser alla procedura non ancora eseguita. Limiti persistenti: handle/bozza persi dopo reload o processo terminato, recupero tramite rilettura prima di modificare ancora; nessun annullamento promesso per una richiesta già inviata.

## 63. Regressione v88: Completa disabilitato dopo ingresso — v89

Segnalazione reale dell'utente: finishManual rimane disabled in Inserimento cloud con owner, calendario valido e coordinatore libero. Branch verificato `5.-feature/sviluppo-cloud`, HEAD `fe0dd88b9a7c7ef5bcc62d4fddf669beb3c4d7d4`; working tree inizialmente pulito. Letti AGENTS, fonti progettuali, §62 e percorsi open/showDay/syncCloudOutcome/canSubmitCloudInsert con il coordinatore e il ripristino dell'app. Nessun test eseguito per la diagnosi: causa ricostruita dal codice e sequenza riprodotta nei nuovi test da lanciare.

### Causa concreta

Il controller riceve stateOperationCoordinator, un wrapper che nella v88 esponeva run ma **non busy**. Il coordinatore interno espone invece busy. I precedenti test del controller passavano direttamente quest'ultimo, senza il ripristino disabledControls di setStateOperationBusy: non coprivano l'integrazione difettosa.

Sequenza della regressione:

1. Prima di open manca il contesto custodito di Inserimento: syncCloudOutcome disabilita Completa e imposta cloudFinishHeld.
2. Entrando nel pannello, il coordinatore blocca i controlli e memorizza disabled=true. Durante il lock, open lega il calendario e sincronizza il controller.
3. canSubmitCloudInsert legge operationCoordinator.busy dal wrapper: undefined, quindi il lock non risulta presente. Il controller considera valido l'invio, abilita prematuramente il controllo e azzera cloudFinishHeld.
4. Il rilascio del coordinatore ripristina lo snapshot precedente, rimettendo disabled=true. La successiva sync vede guardie valide ma cloudFinishHeld già false: il vecchio ramo condizionale non scrive più disabled. Il pulsante rimane bloccato; aggiunte/cambio giorno non risolvono quel vecchio stato.

### Correzione circoscritta

- stateOperationCoordinator espone un getter busy che delega al coordinatore interno. Il controller osserva quindi il lock effettivo durante open, showDay, invio e rilascio; non viene cambiata l'esecuzione di run.
- In modalità cloud, syncCloudOutcome assegna disabled al risultato di **tutte le guardie correnti** ogni volta, anche dopo il ripristino della snapshot. Non usa più cloudFinishHeld per decidere se aggiornare lo stato cloud. Il latch resta per il passaggio al locale, senza sostituire i contratti locali.
- showDay sincronizza al termine del rendering, anche quando il cambio giorno non richiede un'operazione asincrona. Nessun vincolo all'ultima giornata: con contesto valido Completa è disponibile nella prima, nella seconda e nelle altre giornate.
- Restano vincolanti ruolo, identità/revisione, contesto, lock, task UI/invio, letture/conferme, proposta divergente, conflitto ed esito incerto. Nessun disabled=false incondizionato, nessun bypass di replay/revisione e nessun timer.

### Test scritti e stato delle verifiche

Nuovo harness in manual-types usa **le implementazioni effettive** di setStateOperationBusy e stateOperationCoordinator lette da app.js, con DOM e callback di presentazione controllati. Il controller rimane composto con custode, router e adattatore reali; non viene eseguito il bootstrap, né avviato un browser/server.

Nuovo caso: controllo inizialmente disabilitato → ingresso sotto lock (ancora disabilitato) → rilascio e disponibilità → prima giornata → bozza notturna aggiunta → seconda giornata non finale → Completa disponibile → conferma annullata senza invio né consumo ID. Altri casi trattengono la risposta durante il vero lock, poi verificano che risposta incerta/conflitto rimangano bloccati anche dopo ripristini successivi; proposta divergente resta bloccata e conserva campi e ID. Le altre regressioni locali e cloud restano nelle suite esistenti.

**Test scritti senza eseguirli**; nessuna build, controllo sintattico, server, browser, comando remoto, commit o push. Cache **turni-gloria-v89**, sempre **61 risorse**; nessun modulo nuovo o cambiamento strategia SW. Non dichiarato esito positivo automatico o browser della correzione.

```powershell
node --test tests/manual-types.test.mjs tests/calendar-selector.test.mjs tests/service-worker.test.mjs
node --test
```

Prova manuale residua: sul solo calendario sintetico del §62 verificare owner/editor, ingresso in Preparazione, prima giornata, aggiunta alla bozza e seconda giornata: Completa deve essere utilizzabile appena libero il coordinatore. Durante invio resta bloccato; conflitto, incertezza e divergenza richiedono i recuperi già documentati. Confermare soltanto dopo aver controllato la bozza; pulizia circoscritta secondo i conteggi reali della fixture, senza applicare la procedura standard se sono cambiati.

## 64. Profilo, navigazione e catalogo — v90, da verificare

L'utente comunica la v89 collaudata, senza nuovi conteggi attribuiti a questa revisione. Branch verificato `5.-feature/sviluppo-cloud`; working tree inizialmente pulito, modifiche dell'intervento conservate senza commit. Consultati AGENTS, Design System, specifica motion, Auth/sessione, catalogo/creazione, controller e migrazioni applicate. Nessun test, build, controllo sintattico, browser/server o comando remoto eseguito.

### Profilo pubblico e privato: migrazione 016 NON applicata

Nuova `20261222001600_user_profile.sql`, senza alterare 001–015. Nome e cognome vivono soltanto in `turni_private.profile_details`, con RLS attiva e nessun privilegio diretto per PUBLIC/anon/authenticated/service_role. Nessun nuovo dato personale richiesto. `public.profiles` conserva esclusivamente il contratto condiviso esistente: colonne leggibili user_id/display_name e policy di righe della 002/004 invariate. Nessun grant SELECT aggiuntivo, nessuna visibilità dei timestamp o dei nomi privati ai collaboratori.

Due RPC autenticate, SECURITY DEFINER con search_path vuoto e autore ricavato da auth.uid(): `read_my_profile()` e `complete_my_profile(p_first_name,p_last_name,p_display_name)`. Verificano nel database Auth che l'email dell'utente sia confermata; non accettano un target_user del client e non si fidano di metadata/JWT per certificare la verifica. La scrittura aggiorna insieme dati privati e nome pubblico nella stessa transazione. Valori testuali non vuoti, senza controlli o spazi esterni; display_name mantiene il limite SQL esistente di 100 caratteri. Non introdotti limiti numerici arbitrari per nome/cognome. Le modifiche esplicite del proprio profilo usano upsert: fra due aggiornamenti simultanei dello stesso utente prevale l'ultimo commit; non è un protocollo di revisione dei calendari.

La registrazione predisposta invia i tre campi in Auth `data.turni_profile`, senza installare sessioni restituite da signup. Questi sono **dati privati di preparazione**, non un profilo pubblico. Dopo conferma email e accesso ordinario verificato, read_my_profile permette di riprendere la preparazione solo al suo autore. Il form richiede conferma esplicita per salvarla come profilo: i dati Auth non vengono promossi automaticamente a public.profiles. Account già esistenti senza nomi privati risultano incompleti, mantenendo il nome pubblico già presente; il form non sovrascrive i campi modificati durante una rilettura. Prima dell'invio la bozza di registrazione è soltanto in memoria; cancellazioni/Esc e fallimenti conservano i nomi, cambio account/logout li ripulisce. Nessuna nuova persistenza locale di dati personali/password.

**Gate effettivo:** configurazione di produzione/dev frontend `profileEnabled` assente, quindi false. Registrazione con profilo e Salva profilo restano disabilitati con spiegazione; un submit sintetico non aggira il gate. Login, recupero e sessione esistenti restano disponibili. Il provider predisposto accetta profileEnabled:true solo in un successivo intervento autorizzato dopo verifica/applicazione della 016. Non inserire quel flag adesso: non basta pubblicare il client per rendere disponibile il nuovo SQL.

In assenza della 016, la sola lettura già lecita dei propri user_id/display_name da public.profiles alimenta l'intestazione: nome e iniziali derivano dal dato DB, mai dai metadata Auth. Se non c'è nome pubblico compare Completa profilo. Con la 016 attiva verranno usate le RPC. Trasporto solo con accesso ordinario già verificato dal provider, no-store, niente chiavi amministrative. Risposte dopo logout/account/generazione cambiati sono scartate, header e campi precedenti puliti immediatamente. Header apre Account, profilo e uscita; la sessione temporanea del recupero non entra nel servizio.

### Navigazione e stato senza calendari

Due sole destinazioni: Calendario e Impostazioni. Tipologie è un comando delle Impostazioni, riusa lo stesso controller e guardie della bozza, ed esce nuovamente nelle Impostazioni; aria-current rimane su Impostazioni. Le animazioni già approvate sono riutilizzate, nessun parametro nuovo. La gestione Tipologie cloud resta bloccata dal permesso esistente: spostare il comando non abilita la scrittura. Statistiche è spazio progettuale futuro delle destinazioni, senza placeholder o destinazione inattiva.

Con sessione cloud senza calendario attivo, Calendario espone uno stato vuoto e Crea calendario; non mostra la griglia vuota come se fosse IndexedDB. Il pulsante apre la creazione nelle Impostazioni; nessun passaggio implicito al provider locale. Permessi già basati su calendarId/revisione impediscono Inserimento e Modifica finché non viene aperto un calendario valido. Il nome del calendario attivo resta nell'intestazione; il catalogo distingue i calendari altrui anche con il nome del proprietario, o il suo ID pubblico se manca il nome.

### Creazione, scelta e superfici delle azioni

Dopo ricevuta confermata **e** catalogo/snapshot riletti, la creazione offre Apri il nuovo calendario e Resta in quello attivo. Senza calendario attivo si offre solo l'apertura del primo. Nessuna selezione automatica: aprire riusa changeActiveCalendar e le guardie delle bozze, rileggendo lo stato corrente; annullamento conserva il calendario attivo. Doppio clic deduplicato, risposta obsoleta senza opzione di apertura nel nuovo contesto. Incertezza conserva solo Verifica esito; lettura fallita conserva solo Riprova caricamento. Né apertura né scelta Resta ripetono create_calendar.

Ogni riga ha un unico comando ⋮; Apri è dentro la superficie, Attivo rimane un'etichetta. Desktop: menu ancorato con profilo Material Web Menu W-M esistente, senza blur. Smartphone: dialog sheet nativa dal basso con createDaySheetMotion AndroidX e backdrop/blur approvati. Nome, azioni, Chiudi, Esc, backdrop, frecce/Home/End e ritorno al comando; cambio larghezza o contesto chiude tecnicamente la superficie senza attendere l'effetto. La scelta di un'azione non attende la chiusura visiva. Nessun ruolo ARIA complesso aggiunto ai pulsanti nativi.

Rinomina/Elimina locali riusano codice e guardia dell'ultimo calendario. Nel cloud sono disabilitati con testo esplicito, anche per owner: **nessun successo simulato**. La 006 di rinomina esiste sul server, ma manca ancora il percorso client completo con tentativo stabile/replay/conflitto/catalogo e UI dedicata; non viene collegata in questa fase. Eliminazione richiederà una nuova RPC atomica owner-only con revisione/lock/ricevuta, tombstone e rimozione dei contenuti secondo decisioni già discusse, più adattatore e UI. Prima di abilitarla occorre fissare esplicitamente l'eliminazione dell'ultimo calendario: pubblicare catalogo vuoto, invalidare selezione/editor e mostrare questo stato cloud senza creare un calendario locale. La presenza dello stato vuoto qui non autorizza quella cancellazione né la pulizia fisica.

### Test, comandi e prove residue

Scritti senza eseguirli: SQL 016 per conferma Auth, recupero dati privati, completamento/incompletezza, grant/RLS pubblici e privati, estraneo/anonimo e rollback; il bootstrap PGlite simula soltanto due colonne Auth realmente presenti su Supabase. Il runner locale scopre automaticamente migrazione e test. Data API: nuovo `--profile-only`, con preflight 016 prima delle fixture, JWT ordinari, dati sintetici e verifica rimozione anche della tabella privata via cancellazione degli account del runner. Il test richiede un successivo incarico remoto: **non eseguirlo prima di avere approvato e applicato la migrazione**. La regressione Data API ordinaria non obbliga implicitamente a distribuire la 016.

Test applicativi: gate della registrazione e conservazione campi, tre campi espliciti, servizio profilo senza SQL nuovo quando disabilitato, JWT/contesto, risposta obsoleta, intestazione e logout, dati Auth non promossi e bozze conservate; scelta dopo creazione/nessuna creazione ripetuta, primo calendario, navigazione Tipologie e sheet/focus/guardie locali. Aggiornati helper dei test catalogo per cercare le azioni nel menu e non dipendere dalla loro precedente posizione nella riga. Restano le suite già esistenti per recupero, sessione e IndexedDB.

Cache **turni-gloria-v90**, **63 risorse**: aggiunti soltanto i moduli distribuiti cloud-profile.js e components/profile.js. SQL, test e documenti non entrano nella cache/build. Strategia aggiornamenti, esclusioni Auth/API/recovery e attivazione differita invariate.

```powershell
node --test tests/account-interface.test.mjs tests/cloud-profile.test.mjs tests/cloud-session-provider.test.mjs tests/cloud-create-bootstrap.test.mjs tests/calendar-selector.test.mjs tests/manual-types.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node supabase/tests/run-local.mjs $sqlTools 016_user_profile.sql
node supabase/tests/run-local.mjs $sqlTools
node --test
```

Solo dopo approvazione/applicazione remota della 016, in un nuovo incarico: `node supabase/tests/run-api.mjs $supabaseCli --profile-only`. Nessun token, chiave o password nei file o nel resoconto.

Prove browser ancora aperte: header durante refresh/cambio account, campi profilo incompleto e conferma email reale (dopo gate autorizzato); navigazione con bozza Tipologie, layout mobile/desktop e forced colors; catalogo vuoto e creazione del primo calendario, opzioni dopo successo/rilettura fallita, bozze all'apertura; sheet/menu con tastiera, Esc/backdrop, rotazione e sovrapposizioni native, screen reader e PWA. Usare soltanto la fixture sintetica dei §§54/62 e la relativa pulizia circoscritta: nessuna fixture creata da questo intervento. Limiti dichiarati, nessuna verifica automatica o visiva attribuita a codice soltanto scritto.

## 65. Correzioni v90 e attivazione profilo — v91

Stato comunicato dall'utente: **016 applicata e allineata su turni-dev**, **498 test mirati, 1433 applicativi, 1150 controlli SQL locali e 582 Data API superati**, build v90 riuscita. La prova browser ha poi rilevato Salva profilo disabilitato, ⋮ senza apertura e Inserimento cloud non accessibile. Questi esiti sono riferiti alla v90, non certificano la correzione. Branch verificato `5.-feature/sviluppo-cloud`, HEAD `074a2d345b0e0ecaf9dda50dd8fe6f01e9f465cd`, working tree inizialmente pulito. Letti AGENTS e fonti progettuali, conservate le modifiche locali. Nessun test/build/browser/server, account, fixture o comando remoto eseguito dall'assistente.

### Cause individuate dal codice, prima dei fix

1. **Profilo:** il gate per progetto profileEnabled era rimasto assente/false, coerente con lo stato non distribuito del §64. La sola applicazione SQL non cambia la configurazione del client: readProfile usava ancora il fallback alle colonne pubbliche, mentre registrazione con profilo e Salva profilo erano intenzionalmente bloccati.
2. **Azioni:** guardCalendarInterface intercettava in cattura il data-calendar-menu come una mutazione cloud. Il nuovo renderer v90 costruiva il toggle anche per gli utenti cloud, ma non era stata predisposta l'eccezione di sola lettura per aprire il catalogo. Il click non raggiungeva il listener di apertura; i test del renderer isolato non installavano questa guardia e non coprivano l'integrazione.
3. **Inserimento:** showCalendar imponeva dayDetail.hidden=true nello stato cloud senza calendari, ma non lo ripristinava quando il contesto veniva pubblicato con un calendario. Durante login/restore il clear transitorio passa proprio per lo stato vuoto: dopo il caricamento l'owner/editor aveva permessi validi e Aggiungi renderizzato, ma il dettaglio restava nascosto. La v89 sul lock di Completa non era la causa di questa regressione. Anche Modifica nel dettaglio può essere interessata dalla stessa visibilità.

I nuovi test riproducono le sequenze e sono stati scritti prima delle correzioni, **senza eseguirli**. Non dichiarata riproduzione eseguita nel browser o tramite runner.

### Correzioni effettive e confini

- cloudPublicConfig abilita profileEnabled:true per il progetto di sviluppo già configurato. La composizione passa lo stesso flag a provider, profilo e UI registrazione: nessun disabled=false forzato e nessuna nuova sessione Auth. Gli altri costruttori isolati mantengono il default false per configurazioni non esplicitamente autorizzate.
- Registrazione email richiede nome/cognome/nome visualizzato e ripeti password. Dopo signup, la conferma email rimane sul servizio Auth; il client non installa eventuali credenziali restituite da signup. Dopo conferma e accesso esplicito, la 016 ripropone al solo autore i dati di preparazione; Completa profilo li salva con conferma esplicita nella propria sessione verificata. Account esistenti compilano gli stessi campi. Header pubblico e iniziali derivano dal DB, mai automaticamente dai metadata Auth; nome/cognome sono soltanto nella tabella privata o nella preparazione Auth dell'autore. Errori conservano i campi, risposte tardive non pubblicano dati vecchi e logout/cambio account ripulisce immediatamente. Il refresh in background viene rinviato se ci sono modifiche di profilo o un salvataggio pendenti, come già avviene per le bozze dei calendari; la scadenza effettiva resta un confine forte con pulizia dei dati del vecchio contesto.
- La guardia ammette l'apertura del solo pulsante nativo data-calendar-menu, senza data-calendar-action, appartenente al catalogo renderizzato, con utente cloud presente e coordinatore libero. Non concede canWrite né abilita Rinomina/Elimina: click su quelle azioni continuano a essere negati anche se si aggira la sola presentazione disabled. Sheet, menu, chiusura, tastiera, backdrop e ritorno al toggle restano i servizi già approvati.
- showCalendar assegna sempre dayDetail.hidden allo stato vuoto corrente, ripristinando così la visibilità dopo clear → publish, anche al primo calendario creato e al cambio account/calendario. Nessuna modifica alle condizioni owner/editor/viewer o alla RPC save_calendar_snapshot. Le guardie di Inserimento, il completamento v89/v87, la scelta delle bozze e il ritorno al calendario rimangono in vigore.

**Nessuna migrazione 017 necessaria. La 016 e tutte le precedenti restano invariate.** Non servono dry run o push SQL per questo fix. Registrazione con profilo e Salva profilo sono ora abilitati nel codice per la 016 già applicata. Le azioni cloud Rinomina/Elimina rimangono disabilitate secondo §64: necessitano dei rispettivi percorsi API/adattatore/UI completi e di autorizzazione separata; nessun successo simulato. IndexedDB, Crea e sessione temporanea del recupero invariati.

### Test predisposti

- Applicativi: gate pubblico attivo; provider ordinario che legge/salva il profilo senza nuova sessione Auth; profilo esistente salvato/header aggiornato, bozza pendente e risposte dopo logout. Conservati i casi già presenti su registrazione, conferma tramite accesso successivo, profilo incompleto, campi privati di preparazione non promossi nell'header, errori e account cambiato.
- Calendario: clear cloud vuoto → publish calendario owner/editor/viewer sullo **stesso DOM**; ripristino di dayDetail, Aggiungi soltanto per owner/editor e attraversamento della guardia reale in cattura. Menu mobile e desktop provati nei test controllati con renderer **e guardia reali**, non solo chiamando il listener direttamente; Rinomina/Elimina restano negate, focus ritorna al toggle. Il mock closest ora supporta le forme di selettori usate dalla guardia, per non saltarla nei test cloud. Suite manual-types conserva i percorsi effettivi di Inserimento e completamento/ritorno con coordinatore reale.
- SQL locale: estesi i test della 016, non la migrazione, con limite pubblico esistente, scritture dirette negate e service_role senza EXECUTE.
- Data API: --profile-only e suite completa verificano il preflight 016 prima delle fixture. JWT ordinari per owner/editor/lettore, propria RPC e minima visibilità condivisa, estraneo/anonimo, wildcard/timestamp negati, scrittura diretta negata, tentativo di target arbitrario respinto. Controllo RLS/grant effettivi e tabella privata non esposta; verifica email rimossa temporaneamente solo dalla fixture Auth e ripristinata: lo stesso JWT non può aggirare la verifica nel DB. Seconda relazione e revoca dell'ultima cambiano le righe pubbliche visibili senza influire sull'accesso al proprio profilo. L'amministratore serve solo per preparazione/verifiche metadati/pulizia, mai come prova dei permessi ordinari. Il runner elimina le fixture e controlla anche l'assenza dei dettagli privati dopo cancellazione degli account sintetici.

**Nessun test eseguito**, nemmeno mirato o sintattico. Nessuna build e nessuna operazione remota. Cache **turni-gloria-v91**, sempre **63 risorse**; nessun modulo o parametro motion nuovo.

```powershell
node --test tests/account-interface.test.mjs tests/cloud-profile.test.mjs tests/cloud-session-provider.test.mjs tests/cloud-create-bootstrap.test.mjs tests/calendar-selector.test.mjs tests/manual-types.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node supabase/tests/run-local.mjs $sqlTools 016_user_profile.sql
node supabase/tests/run-local.mjs $sqlTools
node supabase/tests/run-api.mjs $supabaseCli --profile-only
node supabase/tests/run-api.mjs $supabaseCli
node --test
```

I comandi Data API sono da eseguire dall'utente sul progetto di sviluppo già collegato, con configurazione esterna e soli dati sintetici del runner. Non incollare JWT/chiavi/password. La regressione completa ora include il profilo; un errore nel preflight blocca la creazione delle fixture.

### Sequenza di verifica e limiti

Dopo i risultati dell'utente, una sola build/pubblicazione frontend della v91, senza cambi dashboard o SQL. Riprovare insieme: account esistente → Salva profilo → header/reload/logout/cambio account; nuova registrazione sintetica → email confermata → accesso esplicito → profilo incompleto precompilato → conferma; ⋮ desktop/mobile → chiusura con Chiudi/Esc/backdrop e focus → azioni locali, cloud scritture ancora disabilitate; login cloud/restore o primo calendario dopo stato vuoto → Aggiungi owner/editor → prima/seconda giornata → Completa → ritorno. Usare solo fixture sintetiche e pulizia dei §§54/62 secondo dati e conteggi realmente prodotti. Non dichiarare effettuati email reale, browser/PWA, screen reader, prove di rete fisica, focus nativo o prestazioni finché non confermati. Nessun deploy, commit o push effettuato dall'assistente.

## 66. Rinomina/Elimina cloud e scelta post-creazione — v92

Esiti comunicati dall’utente per v91: **1442 test applicativi, 1153 controlli SQL, 609 Data API superati**; profilo, menu ⋮ e Inserimento funzionanti nel browser. Nessuna estensione di questi esiti a screen reader, prestazioni o PWA non confermate. Inizio incarico: branch `5.-feature/sviluppo-cloud`, HEAD `f066c08bca46fe7603df8725c8a8b153b5a4397c`, working tree pulito. Letti AGENTS, Design System, specifica motion e contratti cloud. Nessun test, build, controllo sintattico, server, browser, comando remoto, commit o push eseguito dall’assistente.

### Lacune precedenti e intervento

Rinomina non era guasta: la 006 era isolata e mancavano adattatore/router/recuperi/UI. Elimina non aveva ancora una RPC autorizzata. La scelta post-creazione era presente dopo entrambe le letture, ma nascondeva Resta quando mancava il calendario attivo e usava una dicitura diversa: ora offre sempre due opzioni, anche per il secondo calendario. Entrambe restano nascoste durante incertezza o rilettura fallita. Nessun calendario viene aperto automaticamente.

### Contratto server e nuova 017

- 006 invariata: solo proprietario attuale, confronto revisione sotto lock, `changed:false` senza incremento, rinomina effettiva +1, collisione nomi per proprietario, impronta server e ricevuta atomica minima.
- 017: `delete_calendar(p_operation_id,p_calendar_id,p_expected_revision)`, soltanto authenticated/owner. Stesso ordine lock di rename: operazione autore/ID, catalogo owner, riga calendario; salvataggio snapshot condivide il lock sulla riga. ACL e revisione si verificano dopo il lock. Il primo committer avanza la revisione; chi usa la vecchia revisione confligge, chi arriva dopo la tombstone non può scrivere. Le future revoche/trasferimenti devono rispettare lo stesso lock calendario, come da contratto già fissato.
- ID+autore+payload canonico (versione/kind/ID calendario/revisione) sono hashati dal server. Replay identico restituisce soltanto `{ok,revision}` storico prima dell’ACL corrente; ID riusato con payload o kind diverso è PT409. Cancellazione e ricevuta sono un’unica transazione, incluso rollback su errore nell’inserimento della ricevuta. Revisioni exhausted rifiutate, mai overflow.
- Scelta di rappresentazione della tombstone vincolata allo schema attuale: restano ID, owner, revisioni, timestamp e i campi non-null tecnici. `name` diventa **Eliminato**, `origin_id` viene sostituito con UUID tecnico; nessun vecchio nome/origine rimane nella riga. Revision e access_revision avanzano una volta. Si eliminano turni, tipologie, inviti (incluse email/token hash) e membri; nessun recupero/cestino o cancellazione parziale. Le ricevute minime pregresse restano, senza nomi/snapshot; non si introduce una retention/scadenza o pulizia fisica di prodotto. La cancellazione dell’account e la futura pulizia tombstone restano contratti separati.
- Ultimo calendario **cloud** eliminabile: stato vuoto e Crea calendario; non viene creato né selezionato un calendario locale. Regola dell’ultimo calendario **IndexedDB** invariata.
- Nuova RPC invoker `calendar_action_capabilities`, EXECUTE solo authenticated, nessun dato di calendario: dichiara disponibilità di rename/delete. Elimina nel menu resta disabled fino a risposta valida; 404/PGRST202 del server precedente abilita solo la rename già distribuita. Errori rete/privilegi/malformed non autorizzano nuove capability. Nessun grant DML o policy RLS ampliato; 001–016 non modificate.

### Sessione, adattatore e router

`cloud-calendar-actions.js` usa esclusivamente l’accesso verificato del provider ordinario, richieste no-store/omit/redirect-error, deadline e AbortSignal; nessuna credenziale amministrativa o seconda sessione Auth. Payload serializzato una sola volta e handle opaco in memoria. Context generation, logout e cambio account invalidano risultati; il router lega il tentativo anche a provider/backend/calendario selezionato. Ruolo owner del **target** riletto dal catalogo, non desunto da un altro calendario attivo.

`cloudActions.prepareCalendarAction`, `sendCalendarAction`, `replayCalendarAction`, `readCalendarAction` sono capability esplicite; i vecchi metodi cloud legacy restano read-only. Double click deduplicato. Timeout, corpo non valido e risposta persa sono uncertain: solo replay identico, nessuna nuova operazione. Dopo una ricevuta valida, persino replay esegue soltanto le letture. Una rilettura fallita conserva il commit confermato. Letture catalogo → snapshot → fence catalogo devono concordare su contenuto/ruolo/revisione; incoerenza è recupero di lettura, mai seconda mutazione. Non si installa lo snapshot di una vecchia ricevuta. Una revoca dopo le ultime letture non può essere osservata retroattivamente: resta il controllo RLS sulla prossima operazione, senza promesse Realtime.

La pubblicazione mantiene attivo e bozze per rename/non-active delete. Aggiorna il nome dall’elenco riletto; avanza la revisione della base in memoria soltanto se **non ci sono bozze/custodi pendenti** e turni/tipologie coincidono con lo snapshot riletto. Altrimenti mantiene la base per il conflitto guidato dell’editor: incrementarla sotto un custode preparato renderebbe inutilizzabile il suo confronto baseCurrent, anche senza cambiare i campi. Un test con il custode Modifica effettivo conserva proposta, ID e revisione precedente dopo rename. Eliminazione dell’attivo seleziona e carica un altro calendario con ruolo corrente; nessun altro disponibile → clearSelection e stato vuoto. Se non c’era selezione, eliminare un altro calendario lascia nell’elenco. Reset dei controller soltanto dopo le conferme e la pubblicazione di una selezione sostitutiva, non al primo click o alla prima risposta.

### UI e bozze

Stesse sheet AndroidX mobile, menu W-M desktop, blur e dialoghi W-D già approvati; nessun nuovo tuning motion. Owner soltanto; lettore/editor non possono rinominare/eliminare. La cattura ammette i soli pulsanti di capability nel catalogo corrente, poi router/RPC verificano indipendentemente ruolo e contesto. Menu: primo comando abilitato riceve focus; Chiudi/Esc/backdrop e tastiera riusano il contratto esistente. Elimina nomina il calendario e specifica cancellazione definitiva per tutti i collaboratori. Prompt annullato/Esc non invia nulla.

Il gruppo esito, con live region e focus stabile, distingue conflitto certo (Aggiorna elenco e nuova azione esplicita), nome duplicato, errore certo, uncertain (Verifica esito originale), unread (Riprova caricamento) e successo dopo letture. Una seconda conferma delle bozze prima di pubblicare una cancellazione protegge modifiche successive durante l’incertezza; annullarla conserva il commit/handle in unread e non finge di annullare la cancellazione remota. Durante pending/uncertain/unread le nuove mutazioni e l’ingresso negli editor sono bloccati, le bozze rimangono in memoria; il rilascio ripristina capacità e rendering senza conservare un disabled obsoleto.

Guardie di uscita, cambio calendario/account, logout e refresh ordinario coprono creazione e azioni. Navigare fuori dalle Impostazioni, dopo conferma, conserva il recupero nello stesso contesto; cambiare contesto/reload perde l’handle e non annulla un possibile commit. Rientrare richiede rilettura prima di ripetere una mutazione. Nessuna persistenza di tentativi incerti. I contratti IndexedDB, Crea, Modifica e Inserimento restano gli stessi.

### Test scritti e limiti

Nuovi test `cloud-calendar-actions.test.mjs`: provider/sessione reale con trasporto controllato → router → UI → pubblicazione; owner/editor/viewer, deadline/risposta persa simulata, commit+read failure, conflitto/duplicato, doppio click/prompt, payload immutabile/same-name, cambio account/calendario/logout tardivo, bozza/uscita, alternativa/ultimo/no-selected calendar e nessuna revisione avanzata su dati remoti non adottati. `calendar-selector` attraversa renderer e cattura reali su menu/sheet con gate 017 presente/assente, tastiera/focus e azioni locali conservate. Test post-creazione aggiornati per entrambe le scelte, nessuna apertura automatica, recuperi e cambio contesto. Cache v92, **67** risorse (quattro moduli nuovi), strategia SW/Auth/recovery invariata.

SQL 017: privilegi, ruoli, input/revisione/ID/kind, receipt failure con rollback, pulizia contenuti, tombstone, last calendar, replay e revoca. Data API `--calendar-actions-only`: JWT ordinari/RLS, adattatore effettivo, rename e delete, collisioni/revisioni, replay dopo risposta HTTP realmente ricevuta e poi scartata **dal solo trasporto di test**, rollback PostgreSQL con trigger strettamente limitato a ID di fixture, storico dopo revoca e risposta tardiva. Non è un guasto fisico di rete. Aggiunte anche richieste HTTP parallele save/delete dalla stessa revisione e duplicati paralleli di rename/delete: devono lasciare un solo vincitore o una sola ricevuta/revisione, secondo il caso. Il runner completo include il collaudo prima delle revoche dei vecchi test; preflight 017 prima di creare account, fixture tracciate e pulizia verificata. L’amministratore non è usato come prova dei permessi ordinari. SQL/PGlite copre gli ordini sequenziali; Promise.all nel runner remoto avvia HTTP parallelo, ma non impone una barriera deterministica fra transazioni PostgreSQL. Il collaudo stesso è ancora da eseguire; contesa forzata con connessioni indipendenti, rete fisica, screen reader, focus nativo, PWA e prestazioni restano prove aperte. **Nessun test eseguito in questo intervento; nessun numero di successi nuovi dichiarato.**

### Un ciclo di verifica e distribuzione (a cura dell’utente)

Correzione dopo il primo resoconto test v92: il caso delete con risposta persa restituiva `calendar-action-not-allowed` invece di `calendar-action-pending`. La cancellazione era già avvenuta nel trasporto controllato: la nuova lettura del catalogo non trovava più il target, prima di consultare il tentativo pendente. Il router ora controlla il pending dello stesso contesto verificato prima di rileggere catalogo/ruoli; cambi di contesto invalidano prima lo scope, senza ereditare blocchi o autorizzazioni del vecchio account. Asserzioni originali conservate ed estese: nessuna lettura aggiuntiva o nuovo tentativo, anche su un altro target, finché resta disponibile il replay originale. Nessun test eseguito dall’assistente; cache v92 mantenuta per la revisione ancora in collaudo.

```powershell
node --test tests/cloud-calendar-actions.test.mjs tests/cloud-create-bootstrap.test.mjs tests/calendar-selector.test.mjs tests/manual-types.test.mjs tests/cloud-session-provider.test.mjs tests/persistence-contract.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node supabase/tests/run-local.mjs $sqlTools
node --test
```

Il SQL completo include automaticamente `017_calendar_delete.sql`; per isolare un errore: `node supabase/tests/run-local.mjs $sqlTools 017_calendar_delete.sql`. Dopo esito locale positivo:

```powershell
Get-Content supabase/.temp/project-ref
& $supabaseCli db push --dry-run --remote
# Verificare target duksuhxqrdbzqojnbjku e SOLTANTO 20261222001700_calendar_delete.sql.
# Fermarsi su qualunque differenza/errore, prima del comando seguente.
& $supabaseCli db push --remote
& $supabaseCli migration list --remote
node supabase/tests/run-api.mjs $supabaseCli --calendar-actions-only
node supabase/tests/run-api.mjs $supabaseCli
```

Richiedere `cleanupComplete:true`; non pubblicare chiavi/JWT/output sensibili. Solo dopo gli esiti e l’allineamento 001–017, una build (`node scripts/build-static.mjs`) e una sola pubblicazione frontend a cura dell’utente. Il client può essere pubblicato prima senza SQL 017, ma Elimina resta bloccato; la sequenza raccomandata evita quel passaggio intermedio. Nessuna dashboard/DNS modificata dall’assistente.

### Prova browser sintetica dopo il singolo deploy

1. Owner sintetico, nessun calendario selezionato: crea **Collaudo v92 A**. Dopo ricevuta+rilettura devono apparire Apri il nuovo calendario / Resta nell’elenco; nessuna apertura automatica. Resta mantiene lo stato vuoto e l’elenco, Apri passa dalla guardia bozze.
2. Con A attivo crea **Collaudo v92 B**: compaiono sempre Apri / Resta nel calendario attuale; Resta conserva A/data/bozze. Un caricamento fallito non deve offrire queste scelte fino alla riuscita di Riprova caricamento.
3. Rinomina A dal menu desktop e dalla sheet smartphone: annulla/Esc non cambia dati; conferma aggiorna nome e intestazione dopo ricevuta+rilettura, A resta attivo. Un nome già usato da un proprio calendario mostra errore, senza perdere la bozza. Editor/viewer: azioni disabilitate.
4. Due sessioni sintetiche: dopo modifica della revisione dall’altra, azione con revisione vecchia mostra conflitto; Aggiorna elenco, verifica e nuova conferma sono espliciti. Durante incertezza usare solo Verifica esito; test automatici simulano la perdita della risposta, la normale modalità offline del browser non dimostra da sola un commit remoto.
5. Elimina B non attivo: conferma deve nominarlo e indicare permanenza; A e bozze restano. Elimina A attivo con altro calendario: guardie bozze prima di cambiare, snapshot sostitutivo corrente. Elimina l’ultimo: Crea calendario/stato vuoto, Aggiungi/Modifica non disponibili, nessun IndexedDB implicito.
6. Tastiera/Tab/Arrow/Home/End, Esc, backdrop, focus, reduced motion; cambi rapidi di contesto e logout non devono mostrare esiti/dati del vecchio account. Riprovare Modifica/Inserimento e i comandi locali.
7. Pulizia: eliminare soltanto i calendari sintetici creati nella prova. Il catalogo e i contenuti diventano vuoti; **tombstone e ricevute minime restano per contratto**. La pulizia fisica verificata del runner remoto riguarda esclusivamente i suoi ID/account tracciati, non queste prove manuali. Non lanciare cancellazioni generiche di database per ottenere conteggi zero.

## 67. Dialogo post-creazione cloud — v93

Incarico circoscritto: sostituire i due comandi permanenti introdotti al §66 con una scelta modale al termine della creazione. Branch `5.-feature/sviluppo-cloud`, HEAD iniziale `0bf2ab0`, working tree pulito. Letti AGENTS, Design System, specifica motion e contratti della creazione/cambio calendario. Nessuna modifica a SQL, RPC, adattatori, persistenza o gestione delle ricevute. Non attribuiti nuovi risultati positivi alla v92: l’ultimo incarico non ha comunicato numeri di test aggiuntivi.

### Contratto implementato

- Dopo `outcome:confirmed` con ricevuta valida **e** rilettura catalogo/snapshot riuscita e pubblicabile nel contesto corrente, compare il dialogo Material esistente con titolo «Calendario creato. Vuoi aprirlo adesso?», primaria **Apri nuovo calendario**, secondaria **Resta nel calendario attuale**; senza calendario attivo, **Resta nell’elenco**.
- Si registra in memoria l’ID dell’operazione già proposto prima di attendere la scelta: il dialogo compare una sola volta, anche per la seconda creazione, e non riappare su refresh, replay o caricamento ripetuto. Dopo Annulla sul prompt di una nuova creazione non si ripropone la scelta precedente. Nessun bottone Apri/Resta rimane nella pagina; restano soltanto lo stato dell’esito e il catalogo con le sue azioni ordinarie.
- La creazione e le letture restano nel coordinatore esistente. Il dialogo si apre **dopo il rilascio** del coordinatore: mantenere quel lock durante Apri impedirebbe al cambio calendario di acquisirlo. Busy della creazione viene rilasciato, ma il flag della scelta in corso deduplica i clic e disabilita nuova creazione/refresh fino alla risposta.
- Apri chiude prima il dialogo e chiama `openCreatedCalendar` già collegato a `changeActiveCalendar`: guardie delle bozze, conferme di scarto, nuove letture, ruoli e contesto sono quelli esistenti. Se la guardia viene annullata o la lettura di apertura fallisce, il calendario precedente e la bozza restano disponibili; la scelta consumata non viene ripetuta automaticamente, il calendario creato resta apribile dal catalogo. Non viene inviata un’altra creazione.
- Resta, Esc e backdrop non cambiano la selezione. Il servizio dialoghi restituisce false alla chiusura; il callback di apertura viene invocato soltanto per true e contesto ancora corrente. Logout, altro account/provider/calendario e risposte tardive non attivano un calendario del contesto precedente. Il lifecycle esistente annulla dialoghi/coda al cambio account.
- Un esito incerto conserva Verifica esito con lo stesso tentativo; una ricevuta confermata con lettura fallita conserva Riprova caricamento. Il dialogo non compare per la semplice presenza nel catalogo o durante questi recuperi: solo la loro riuscita verificata lo abilita.
- Focus: il dialogo generale mantiene focus iniziale sulla scelta sicura e ritorno al controllo d’origine. Apri lascia al percorso esistente il focus dell’attivazione; Resta o guardia annullata ripristinano un controllo valido senza riportare il focus al vecchio account o sottrarlo a un altro elemento corrente. Nessun salvataggio, comando o risultato dipende dalla fine di un’animazione.

### Backdrop e Motion

Il dialogo generale aveva già Esc ma nessun light-dismiss sul backdrop. Aggiunta l’opzione `dismissOnBackdrop`, attivata soltanto nella richiesta post-creazione. Verifica geometrica di pressione e click fuori dalla superficie, identità della richiesta, annullamento della pressione e reset su chiusura/coda: una pressione della richiesta precedente non può chiudere quella successiva. Le altre conferme conservano il comportamento precedente. Fallback senza Pointer Events: pulsanti nativi ed Esc; nessun nuovo valore temporale o soglia di trascinamento. Motion/blur/reduced motion rimangono il profilo W-D al pin della specifica §8.11. Cache **turni-gloria-v93**, sempre **67 risorse**, nessun nuovo modulo.

### Test predisposti e verifica a cura dell’utente

Aggiornati test provider/router/UI per testo e comportamento della scelta, prima/seconda creazione, una sola presentazione, assenza dei bottoni permanenti, recuperi senza seconda RPC, doppio clic, cambi di contesto e richieste tardive. Integrazione con coordinatore reale e `activateCloudCalendar` per verificare il rilascio del lock e la pubblicazione; guardia effettiva delle bozze estratta dal controller applicativo per l’annullamento del cambio. Test del servizio dialoghi reale per Apri, Resta/Esc/backdrop, focus, coda, pointercancel e conservazione delle conferme senza opzione. Aggiornata aspettativa cache. **Test scritti senza eseguirli; nessuna build, controllo sintattico, server, browser, comando remoto, commit o push.** Solo revisione statica del diff, con gestione CRLF.

```powershell
node --test tests/cloud-create-bootstrap.test.mjs tests/dialog.test.mjs tests/calendar-selector.test.mjs tests/service-worker.test.mjs
node --test
```

Prova browser dopo build/pubblicazione dell’utente: primo calendario senza selezione → attendere ricevuta/rilettura → Resta nell’elenco; seconda creazione con calendario attivo → Resta mantiene attivo/bozza, Apri esegue il cambio e le eventuali conferme. Ripetere Esc e click sul backdrop, pressione dentro/trascinamento fuori, doppio clic sulla primaria, tastiera, smartphone/PWA e reduced motion. Su errore di lettura non deve esserci domanda di apertura finché Riprova caricamento non riesce; su incertezza solo Verifica esito. Cambio account durante una richiesta non deve mostrare o aprire dati vecchi. Non devono rimanere bottoni Apri/Resta nella pagina. Queste prove, focus nativo e screen reader restano non eseguiti dall’assistente; usare soltanto calendari sintetici e pulizia circoscritta del §66.

## 68. Tipologie cloud ed eliminazione di turni esistenti — v94

### Stato e audit del contratto

Si parte da v93 approvata dall’utente, branch `5.-feature/sviluppo-cloud`, HEAD `9756761`; checkout inizialmente pulito. Nessun nuovo esito numerico attribuito alla v93. Questo intervento scrive test ma non li esegue: nessuna build, controllo sintattico, browser/server, email, fixture remota, migrazione remota, commit o push.

**Non serve una migrazione 018.** La RPC `save_calendar_snapshot` della 014, tramite preparazione 013, legge il vecchio snapshot sotto lock e applica 007–012 prima della scrittura atomica con revisione/ricevuta. La 011 protegge contenuti e identità delle tipologie referenziate dal vecchio/nuovo snapshot e le versioni archiviate; consente archiviazione/riattivazione compatibile e nuove versioni con ID distinto. La 012 permette la rimozione di voci e la compattazione dell’ordine senza trasformare turni storici invariati in nuovi candidati di sovrapposizione. Nessuna modifica alle migrazioni 001–017, ai grant o alle scritture dirette negate.

Precisazione importante: nel contratto locale `isUsed` significa presenza di riferimenti nei turni attuali, non “utilizzata almeno una volta nella vita”. La 011 segue questo perimetro. Dopo l’eliminazione dell’ultimo riferimento, una tipologia attiva può risultare inutilizzata in una successiva operazione; una versione archiviata resta protetta. Non viene inventato un registro storico permanente né una migrazione dei dati.

Prima dell’intervento il controller Tipologie passava dal salvataggio locale e assegnava temporaneamente la lista allo stato; Elimina turno era nascosto nel cloud e usava la cancellazione locale. Ora i rami cloud costruiscono l’intento senza mutare lo stato prima della ricevuta. I rami IndexedDB conservano le API e le regole esistenti.

### Contratto implementato

- Capability specifiche owner/editor, identità account/calendario attivo e revisione valida; `canWrite` generico resta falso. Viewer, sessione assente e catalogo senza selezione non accedono alle azioni. Tipologie nelle Impostazioni conserva il controller e le protezioni del modulo.
- Creazione, modifica in loco se non referenziata, nuova versione se usata, archiviazione, riattivazione se sigla disponibile e rimozione di tipologia attiva inutilizzata seguono le scelte locali. ID della nuova versione stabile nel tentativo; gli altri tipi e i turni restano nello snapshot completo. Le versioni archiviate non sono rimosse o riscritte.
- Elimina turno conferma data/tipologia/orario e conserva ID/data dell’elemento. Toglie soltanto quell’ID, elimina la chiave del giorno solo se vuota, conserva tipologie e altre giornate (anche notturni adiacenti). Il server decide il conflitto sulla revisione, non il client.
- Custode comune `cloud-snapshot-change`: intento e snapshot clonati, revisione e handle immutabili in memoria, invio deduplicato. Dati/revisione vengono pubblicati una volta sola solo con ricevuta valida e contesto/base ancora correnti. Una ricevuta confermata con base locale cambiata richiede lettura esplicita, senza riscrittura.
- Incertezza: disponibili solo Verifica esito con ID/payload originali e uscita protetta. Nessun nuovo tentativo, annullamento della richiesta remota o successo presunto. Campi successivi conservati; il replay non li incorpora. Anche Elimina è bloccato se la modifica dello stesso turno è già incerta.
- Conflitto certo: Riallinea proposta rilegge catalogo/ruolo e snapshot, descrive base, dati remoti e intento nel dialogo esistente. Annulla non adotta nulla. Conferma adotta la base letta e prepara un nuovo ID, senza invio. Turno eliminato/spostato, tipologia divenuta usata/archiviata, ID o sigla incompatibili bloccano la proposta invece di ricreare dati. L’utente annulla la proposta conservando i campi e la corregge. Un turno cambiato ma ancora nello stesso giorno può essere eliminato solo dopo il confronto e una successiva azione esplicita “Elimina turno proposto”.
- Cambi di contesto invalidano pubblicazione, confronto e risposte tardive. Il custode controlla anche la firma della base durante le letture. Un’altra bozza aperta in Inserimento/Modifica/Tipologie blocca l’avvio delle nuove azioni finché non viene risolta esplicitamente; non è scartata in silenzio.
- Campi modificati durante l’attesa restano disponibili. Le tipologie non cambiano questi valori al completamento; la loro baseline viene aggiornata al record confermato. Elimina non riporta automaticamente al calendario se nel frattempo sono cambiati i campi. Altrimenti riusa il ritorno contestuale/focus già presente.
- Uscita, cambio calendario/account e logout richiedono le guardie esistenti. Uscire da un’incertezza perde l’handle in memoria ma non annulla un possibile commit: rimane un recupero Ricarica nello stesso contesto e non si prepara un nuovo intento da quel recupero. Reload non persiste bozza, handle o ricevute client; richiede rilettura prima di proseguire. Nessuna nuova persistenza di dati o credenziali.

### Interfaccia, focus e motion

Due regioni statiche di recupero per Tipologie ed Elimina, stato live e comandi nativi: Verifica esito, Riallinea proposta, Salva proposta/Elimina turno proposto, Annulla proposta, Ricarica. Niente nuova animazione: conferme e confronti usano W-D del §8.11 della specifica motion al pin Material Web esistente. Blur, tinte, tastiera, reduced motion e Shared Axis/Fade Through degli editor conservati. Se un comando di recupero scompare dopo risposta valida, focus sullo stato visibile, salvo dialogo aperto; ricostruzione delle tipologie conserva il servizio di focus esistente. Verifica nativa ancora necessaria.

Cache `turni-gloria-v94`, 69 risorse precache: aggiunti i soli moduli servizio/componente comuni. Attivazione differita, esclusioni Auth/recovery e strategia rete/cache non cambiano.

### Test predisposti e unico ciclo locale

`tests/cloud-snapshot-change.test.mjs`: builder, storia, identità, input invariato, ricevuta/replay/doppio clic, conflitto e adozione esplicita, target scomparso/divenuto usato, revisione/base cambiata, ruolo/account/logout, recupero dopo uscita incerta e perdita handle. `tests/manual-types.test.mjs`: controller effettivi con router/adattatore e trasporto controllato per gestione tipi e cancellazione, conferma, selezione, ritorno, replay e campi successivi. Permessi e Service Worker aggiornati; la regressione calendar-selector resta nel ciclo.

`supabase/tests/014a_type_and_delete_flows.sql` è un **test, non una migrazione**: flussi di tipi/turni sulla RPC esistente, riferimenti storici, vecchie sovrapposizioni invariate, revisione, rollback, replay e DML negato. Auto-incluso nel runner completo. `support/type-delete-api-cases.mjs` è incluso nel runner Data API completo e in `--snapshot-save-only`, con JWT ordinari, owner/editor/viewer/estraneo/anonimo, revoca e ricevuta storica, ID riusato con payload diverso e pulizia tramite il runner esistente. La risposta persa viene simulata dal consumatore dopo HTTP riuscito; non misura un guasto fisico di rete né contesa fra transazioni indipendenti.

Eseguire una volta in locale, con `$sqlTools` già configurato come nei collaudi precedenti:

```powershell
node --test tests/cloud-snapshot-change.test.mjs tests/manual-types.test.mjs tests/calendar-permissions.test.mjs tests/calendar-selector.test.mjs tests/service-worker.test.mjs
node supabase/tests/run-local.mjs $sqlTools
node --test
```

Per isolare un eventuale errore SQL: `node supabase/tests/run-local.mjs $sqlTools 014a_type_and_delete_flows.sql`. Non occorrono dry run o push SQL: nessuna migrazione nuova. Il collaudo Data API predisposto resta da eseguire a cura dell’utente sul progetto di sviluppo con la configurazione esterna già esistente; nessun esito remoto nuovo dichiarato.

### Prova browser ancora necessaria e limiti

Usare solo un calendario sintetico dedicato. Owner/editor: creare un tipo, usarlo in un turno (anche notturno), modificarlo confermando nuova versione, verificare il riferimento storico, archiviare/riattivare liberando prima la sigla, eliminare un tipo attivo non usato. Eliminare un turno fra più voci e l’ultimo del giorno: gli altri ID/giorni e i tipi devono restare. Provare annullamento, focus e ritorno al giorno. Viewer/nessun calendario non devono avere comandi mutativi.

Con due account autorizzati, avanzare la revisione sull’altro client prima dell’invio: confronto esplicito, annullamento senza perdita e nuovo tentativo solo dopo conferma. Se il target remoto è scomparso non deve essere ricreato. Verificare incertezza solo con fault controllato: stesso ID/body, nessun invio nuovo, campi successivi conservati, uscita/reload con avviso di possibile commit. Non equiparare DevTools offline a perdita certa della sola risposta dopo commit.

Ripetere doppio clic, cambio account/calendario/logout durante attesa, tastiera e focus nativo, smartphone/PWA, reduced motion e annunci con screen reader. Queste prove e le misure di prestazione non sono eseguite dall’assistente. Pulire solo il calendario sintetico con il percorso cloud autorizzato; la tombstone/ricevute minime restano secondo 017, nessuna pulizia fisica dei dati reali. Confronti di dati e campi restano in memoria: chiusura/reload non promettono recupero della proposta. Le revoche effettive sono fatte rispettare dalla RPC; la UI non riceve notifiche realtime dei cambi di ruolo.

## 69. Audit completo del runner Data API v94 — fixture composte e cleanup

### Esiti comunicati e causa

La v94 non è ancora pubblicata. L’utente comunica **185 test mirati, 1507 applicativi e 1247 controlli SQL locali superati** prima di questo audit. La suite Data API completa si è interrotta prima su `owner reads expected operation_receipts scope` (370 controlli precedenti), poi su `owner adapter catalog scope` nella fase `isolated cloud adapter with ordinary user JWTs` (483 controlli precedenti); entrambe le esecuzioni hanno riferito `cleanupComplete:true`. Sono esiti parziali, non un collaudo completo positivo. I nuovi test di questo audit non sono stati eseguiti dall’assistente.

Gli account non sono riutilizzati: ogni run crea quattro identità con email sintetica contenente un run UUID e marcatore Auth `turni_step2_run`. Il nuovo helper tipi/eliminazione lascia fino alla pulizia finale un calendario proprietario con relazione viewer e ricevute di create/save; revoca invece la relazione editor prima di terminare. Le precedenti fasi di creazione, snapshot, adattatori e rinomina hanno pulizie intermedie proprie, ma la loro presenza non autorizza il runner successivo a presumere cataloghi di dimensioni fisse. I dati aggiuntivi individuati sono della **stessa esecuzione**, non ricevute o calendari di utenti preesistenti. Non occorre cancellarli prima della matrice.

### Audit della sequenza e correzioni

| Fase | Ambito e verifica |
| --- | --- |
| Preflight / ICU | Conteggi di metadati (RLS, migrazioni specifiche, grant, confronti Unicode), non assunzioni sul numero totale di dati. Conservati. |
| Adattatore creazione / RPC create | Operazioni e nomi casuali propri; snapshot e ricevute già indirizzati per ID. Tracciamento anticipato dei calendari confermati; tutti i cataloghi riletti confrontati integralmente, anche dopo replay e recupero delle sole letture. Omonimi individuati per i due ID attesi, non per il solo nome. |
| Adattatore save / RPC snapshot / rename | Target UUID propri, revisioni e ricevute per operazione, fault con nomi e condizioni sintetici; pulizie intermedie per target generati o calendario scoperto da ricevuta propria e proprietario sintetico. Nessuna assunzione di database globalmente vuoto trovata. Conservati. |
| Tipologie/eliminazione v94 | Calendario tracciato e ricevute legittimamente conservati fino al finally del runner. Nessuna cancellazione preventiva per adattarsi ai vecchi conteggi. |
| Matrice JWT | Filtri sui quattro calendari/account di base; ricevute sul solo ID operazione riservato della matrice mantenendo tutti gli autori nel filtro. Oltre ai conteggi esatti, confronto di identità per profili, calendari, membri, tipi, turni e inviti; autore/operazione per le ricevute. Una sostituzione con una riga altrui dello stesso numero fallisce. |
| Adattatore read | Rimossi conteggi globali fissi di owner/editor/viewer/estraneo. Confronto dell’intero catalogo con tutte le fixture tracciate e gli accessi correnti. Omonimi: confronto completo prima della selezione dei due ID; revoca: deve sparire il target revocato, non gli eventuali calendari propri indipendenti. Cambio account: confronto completo del nuovo contesto. Snapshot coerente deve avere anche ID e origine ICS della fixture richiesta. |
| Profili/relazioni | Query per user ID; revoche e seconde relazioni sui soli calendari base, con ripristino esplicito. La nuova fase tipi ha già revocato l’editor, quindi non falsifica la prova dell’ultima relazione. Nessun conteggio globale da ampliare. |
| Azioni calendario | Target, rollback, ricevute, tombstone e revisioni propri. Cataloghi delle riletture di rinomina/cancellazione controllati integralmente; snapshot rinominato deve mantenere l’ID richiesto. |
| Anonimo / lifecycle Auth | Privilegi negati conservati; filtri della matrice allineati anche per le prove anonime. Cataloghi del provider prima/dopo refresh confrontati integralmente. Login/logout e invalidazione delle risposte tardive non cambiano. |
| Coerenza snapshot / revoca finale | Scritture amministrative solo sulla fixture base per una revisione atomica; letture con JWT viewer. Query dei turni dopo revoca già limitata ai calendari base. Conservata. |

Il controllo comune legge via SQL **solo i metadati delle fixture tracciate** (proprietario, nome, revisione, tombstone e membri) e calcola in JavaScript l’accesso atteso: proprietario corrente oppure membership corrente, escludendo tombstone. Non chiama il helper RLS per costruire la risposta attesa. Le prove sono le risposte ottenute con JWT ordinari, confrontate senza filtraggio lato client: tutti gli ID, ruoli, proprietari, nomi e revisioni devono coincidere, senza duplicati. La matrice base mantiene inoltre aspettative indipendenti esplicite sulle fixture seminate. Un calendario estraneo alla prova restituito a un account appena creato è un errore, non una riga ignorata. Il database può contenere dati preesistenti, ma tali account sintetici non hanno relazioni legittime verso di essi.

### Sicurezza della pulizia

Il tracciamento accetta solo UUID e non usa nomi per autorizzare la cancellazione. Prima di qualunque DELETE finale, il runner rilegge gli account Auth e verifica ID, email sintetica esatta e marcatore del run; verifica poi che ogni calendario esistente tracciato appartenga agli attori sintetici e che non vi siano calendari posseduti da essi fuori dal registro. Un ID HTTP errato di un proprietario reale, un account di un altro run o un calendario non tracciato **blocca** la pulizia; non viene eliminato automaticamente.

La transazione di cleanup blocca le righe candidate e ripete la guardia di ambito prima dei DELETE. Turni, tipi, membri, inviti e calendari sono limitati agli ID tracciati; le ricevute sono limitate agli autori appena verificati come sintetici (incluse quelle delle fasi precedenti). Auth viene eliminato soltanto per gli account verificati; controlli successivi confermano assenza nelle tabelle pubbliche, Auth e, dove previsto, profili privati. I finally degli helper mantengono le pulizie ristrette ai propri target generati o alle ricevute/operazioni sintetiche. Non vengono cancellati ricevute, account o calendari reali per far tornare un’asserzione.

Se l’accesso amministrativo manca, un’origine non è verificabile o la guardia trova un ambito inatteso, `cleanupComplete` deve restare falso e il resoconto indica soltanto il run ID per un’ispezione circoscritta. Non viene promesso un recupero automatico di fixture non tracciate dopo guasti arbitrari. Non è stato eseguito alcun comando remoto durante l’audit.

### Regressioni predisposte e ciclo unico

`tests/api-fixture-scope.test.mjs`: sequenza composta con calendari di fasi precedenti, omonimi fra proprietari, revoca con calendario proprio ancora valido, cambio account, ricevute pregresse, cataloghi con righe esterne o sostituite a conteggio invariato, matrice base, tombstone, controllo del piano/SQL di cleanup e rifiuto di account vecchi/ID esterni/dati non tracciati. Un caso attraversa il codice effettivo di `testCloudReadAdapter` con il vero adattatore e trasporto locale controllato; non importa né avvia il runner remoto. Restano le regressioni di `tests/api-receipt-scope.test.mjs` e dei probe di rete simulati.

Un solo ciclo locale, poi **una sola esecuzione completa Data API**, senza ripetere separatamente i selettori:

```powershell
node --test tests/api-fixture-scope.test.mjs tests/api-receipt-scope.test.mjs tests/cloud-create-adapter-probe.test.mjs tests/cloud-save-adapter-probe.test.mjs
node --test
# Solo dopo esiti locali positivi, con il percorso CLI già configurato:
node supabase/tests/run-api.mjs $supabaseCli
```

Non serve ripetere migrazioni/dry run o build: nessun cambiamento SQL/RLS, applicativo, precache o cache v94. I precedenti 1247 controlli SQL restano l’esito riferito, non una nuova esecuzione. Il numero Data API aumenterà per le nuove asserzioni: atteso `result:passed` insieme a `cleanupComplete:true`, non un totale fisso. I test locali controllati non certificano la risposta effettiva del server, la concorrenza fisica di rete o il nuovo cleanup remoto: questi restano da confermare nel singolo collaudo completo a cura dell’utente. Nessun test, build, controllo sintattico, server/browser, comando remoto, commit o push eseguito dall’assistente.
