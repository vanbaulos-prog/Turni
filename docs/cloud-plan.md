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
