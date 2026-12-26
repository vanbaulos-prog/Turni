# TURNI — Schema cloud, passo 2

## Nota Auth v66 — proposta password, non applicata

La documentazione presente non attesta il minimo o la composizione password attualmente configurati. Per il client senza MFA si propone minimo **15 caratteri**, come NIST SP 800-63B-4 §3.1.1.2: turni-dev → Authentication → Sign In / Providers → Email → Minimum password length. La dashboard non è stata modificata; nessuna migrazione SQL imposta questa policy Auth. Non rendere i consigli UI requisiti dichiarati attivi. Dettagli, distinzione fra policy server e guida locale, fonti e prove contingentate per non consumare email in `docs/cloud-plan.md` §25. Il client non impone un massimo né tronca password lunghe; Auth può rifiutarle secondo i propri limiti. Nessuna promessa di accettazione o di robustezza basata soltanto sul feedback.

Le quattro migrazioni sono applicate al progetto di sviluppo dedicato. Il primo collaudo Auth/Data API e il successivo intervento sulle colonne dei profili sono registrati sotto. L'applicazione continua a utilizzare l'adattatore locale v47. I file SQL non fanno parte del precache PWA.

## Collegamento CLI e anteprima remota

Progetto di sviluppo collegato su incarico esplicito, `turni-dev`, riferimento `duksuhxqrdbzqojnbjku`. Installata CLI Supabase 3.8.0 nella cache npm, con configurazione locale generata tramite `supabase init`. Il progetto vanilla conserva la propria struttura, senza manifest npm o dipendenze applicative aggiunti.

Il login è stato completato dall'utente nei prompt locali. Completato `supabase link --project-ref duksuhxqrdbzqojnbjku`, poi eseguito `supabase db push --dry-run --remote`. Codice di uscita 0. La CLI ha confermato il dry-run e ha elencato queste migrazioni da applicare:

1. `20261222000100_calendar_schema.sql`
2. `20261222000200_calendar_rls.sql`
3. `20261222000300_calendar_snapshot.sql`

Il target mostrato dalla CLI è `project turni-dev (duksuhxqrdbzqojnbjku) · production`. Il riferimento corrisponde al progetto autorizzato. L'etichetta `production` è registrata come informazione del target CLI da considerare prima dell'eventuale applicazione. Nessun errore nel dry-run. L'anteprima elenca le migrazioni pendenti e non ne esegue il contenuto SQL, quindi la validazione delle migrazioni sul PostgreSQL remoto rimane aperta.

L'esecuzione si è fermata al dry-run. Nessun push effettivo, modifica dello schema dalla dashboard o accesso ai dati dell'applicazione. I file SQL sono rimasti invariati. Nuovi file locali della CLI, `supabase/config.jsonc` e `supabase/.gitignore`. Quest'ultimo esclude `.temp` e `.branches`, inclusi i metadati del collegamento. Il documento contiene soltanto nome e riferimento pubblico del progetto.

Per riutilizzare la versione della CLI dalla cache npm:

```powershell
npm exec --yes --package=supabase@3.8.0 -- supabase login
npm exec --yes --package=supabase@3.8.0 -- supabase link --project-ref duksuhxqrdbzqojnbjku
npm exec --yes --package=supabase@3.8.0 -- supabase db push --dry-run --remote
```

Eventuali password e token si inseriscono direttamente nei prompt della CLI. In quell'incarico l'esecuzione si è fermata al dry-run. Applicazione delle migrazioni e collaudo Auth/JWT/Data API sono stati autorizzati successivamente e sono registrati nella sezione seguente.

## Applicazione e collaudo Auth/Data API reale

Su successivo incarico è stato eseguito `supabase db push --remote`. Al prompt erano presenti soltanto le tre migrazioni previste, confermate e applicate con uscita 0. `supabase migration list --remote` ha verificato l'allineamento locale/remoto di `20261222000100`, `20261222000200` e `20261222000300`. Il collaudo seguente è stato autorizzato separatamente dall'applicazione delle migrazioni.

Il runner `tests/run-api.mjs` usa il progetto collegato `duksuhxqrdbzqojnbjku`, recupera le chiavi tramite CLI mantenendole in memoria, crea quattro account sintetici con Auth Admin e ottiene sessioni reali tramite password grant. Ogni sessione è verificata con Auth e ha il ruolo ordinario `authenticated`. Proprietario/editor/viewer sono autorizzazioni per calendario definite dai dati, mentre l'estraneo possiede soltanto il proprio calendario separato.

L'accesso amministrativo è utilizzato per preparazione delle fixture, aggiornamenti delle sole fixture per la prova di coerenza, metadati, confronto ICU e pulizia. Le prove dei permessi utilizzano esclusivamente JWT utente ottenuti dal login o richieste anonime. Password e JWT sono generati e mantenuti in memoria. Il runner intercetta l'output CLI contenente chiavi e pubblica soltanto fasi, conteggi e osservazioni consentite. Gli account sono creati già confermati, senza invii email.

Esecuzione finale con uscita 0, **253 controlli superati**, PostgreSQL remoto **17.12**, codifica UTF-8. Il conteggio comprende 19 letture durante due aggiornamenti atomici delle fixture e può variare con il numero di letture sovrapposte nel tempo.

| Area verificata | Esito effettivo |
| --- | --- |
| RLS delle sette tabelle | Attiva, verificata nei cataloghi PostgreSQL |
| Auth/password grant/JWT | Quattro login e verifiche Auth riusciti, ruolo ordinario `authenticated` |
| Lettura calendari | Proprietario vede due calendari attivi della prova, editor/viewer il condiviso, estraneo il proprio |
| Membri, tipi e turni | Perimetri attesi nei quattro account, con storico e tipi archiviati leggibili |
| Profili | Nomi dei collaboratori visibili soltanto nel perimetro condiviso, estraneo isolato |
| Inviti e ricevute | Inviti visibili al proprietario, ricevute al relativo autore |
| Colonne riservate | `token_hash` e `payload_hash` non selezionabili dagli utenti |
| Scritture dirette | POST/PATCH/DELETE negate su tutte le sette tabelle per ciascuno dei quattro utenti e per l'anonimo, codice `42501` |
| Accesso anonimo | Letture delle sette tabelle e snapshot negati |
| Esposizione API | Sette tabelle pubbliche raggiungibili secondo grant/RLS, schemi `turni_private` e `auth` esclusi con `PGRST106`; helper privato assente dalle RPC pubbliche con `PGRST202` |
| Snapshot | Accesso consentito a owner/editor/viewer, `null` per estraneo e calendari inaccessibili/eliminati; origine, ordinamento, tipi archiviati e notturni conservati |
| Coerenza snapshot | 19 letture con JWT viewer durante aggiornamenti atomici delle sole fixture, coppia revisione/descrizione coerente e revisioni finali confermate |
| Revoca di appartenenza | Lo stesso JWT editor perde immediatamente snapshot e turni dopo la revoca |
| Logout | Refresh token rifiutato dopo logout; access token già emesso continua a leggere Data API con HTTP 200 finché valido |
| Token malformato | Rifiutato con HTTP 401 |
| Compatibilità ICU | Superati gli stessi 16 confronti nomi e 16 confronti sigle previsti nel collaudo locale |
| Pulizia | Quattro utenti Auth assenti dopo rimozione e zero righe delle fixture in tutte le sette tabelle |

Il comportamento osservato al logout corrisponde al ciclo di vita documentato dei JWT già emessi. Le future scelte UI/offline devono distinguere logout locale, revoca del refresh e scadenza dell'access token. La revoca dei permessi sul calendario è letta dal database e ha avuto effetto sullo stesso access token ancora valido. [Supabase, sign-out](https://supabase.com/docs/guides/auth/signout)

La prima esecuzione reale aveva superato 209 verifiche. Aggiunti successivamente controlli espliciti del ruolo Auth, RPC private, ICU e pulizia. Il primo tentativo del confronto ICU ha rilevato che `supabase db query --read-only` usa `supabase_read_only_user`, privo di EXECUTE sul normalizzatore privato. Corretto soltanto il runner, eseguendo quel SELECT nel contesto amministrativo già autorizzato per le verifiche tecniche. I permessi applicativi sono stati verificati tramite JWT e non attraverso quel ruolo. Nessuna modifica alle migrazioni o ampliamento di grant.

Per ripetere con la CLI già autenticata e collegata:

```powershell
node supabase/tests/run-api.mjs "<percorso locale di supabase.exe>"
```

Il runner verifica il riferimento autorizzato, usa UUID nuovi per ogni esecuzione, limita i dati ai soli account e calendari creati dalla prova e ne verifica la rimozione in `finally`. Il codice di uscita è diverso da zero se fallisce una prova o la pulizia. La pulizia usa il ruolo amministrativo per le proprie sole fixture. Nessuna dipendenza aggiunta all'applicazione.

### Confronto con PGlite e limiti

I 366 controlli PGlite impiegano PostgreSQL 19.0 WebAssembly e un supporto Auth minimo. Il collaudo remoto aggiunge gateway, Auth/JWT e permessi effettivi della Data API su PostgreSQL 17.12. I conteggi coprono insiemi diversi. Le 334 asserzioni SQL dei file `001`–`003` non sono state rieseguite integralmente sul server in questo incarico API. I 32 confronti Unicode sono stati ripetuti e hanno concordato.

Il logout/refresh e l'identità di `supabase_read_only_user` sono differenze osservate rispetto al contesto locale. La scadenza naturale di un JWT non è stata attesa e non è dichiarata verificata. Le prove SQL negative dei vincoli, TRUNCATE, prestazioni misurate e l'intera matrice multiconnessione rimangono distinte dal collaudo API svolto. La prova di snapshot concorrente copre le fixture e le richieste effettivamente eseguite.

Non è stata necessaria alcuna configurazione manuale della dashboard. Applicazione, login UI, persistenza IndexedDB e cache v47 conservano il proprio stato. Le modifiche locali precedenti sono preservate. Nessun commit o push Git eseguito.

## Limitazione dei profili applicata e verificata

Decisioni registrate nel piano cloud §15, nomi univoci per proprietario, profili condivisi limitati a `user_id`/`display_name`, import cloud inizialmente rigoroso, tombstone e ricevute minime. Contratto di cancellazione da precisare prima di introdurre pulizia fisica dei calendari.

Il precontrollo remoto ha rilevato SELECT di tabella per `authenticated`, nessun grant di colonna residuo, nessun SELECT a PUBLIC e nessuna appartenenza ereditata dei ruoli API. La migrazione `20261222000400_profile_columns.sql` revoca SELECT di tabella e di colonna da PUBLIC e ruoli API, poi concede solo ID/nome ad `authenticated`. Conserva la policy `profiles_read` e il predicato `turni_private.can_read_profile(user_id)`. Un grant ereditato più ampio provoca errore e rollback, senza modifiche automatiche ai ruoli genitori.

Dry-run e prompt del push hanno mostrato soltanto la nuova migrazione sul riferimento `duksuhxqrdbzqojnbjku`. Applicazione riuscita con uscita 0. `supabase migration list --remote` ha confermato le quattro versioni allineate. Verificati invariati gli SHA-256 dei tre file già applicati.

| Ruolo | SELECT tabella profili | `user_id` / `display_name` | Timestamp |
| --- | --- | --- | --- |
| `authenticated` | Assente | Concesso, con RLS | Negato |
| `anon` | Assente | Negato | Negato |
| `service_role` | Assente | Negato | Negato |
| PUBLIC | Assente | Nessun grant | Nessun grant |

Metadati verificati dopo il push, incluso l'accesso effettivo. Il proprietario tecnico `postgres` conserva i privilegi amministrativi. Le prove degli utenti sono state eseguite con JWT ordinari, senza utilizzare il proprietario tecnico come prova delle autorizzazioni.

Esiti di questo intervento:

- 395 controlli SQL/confronti su PGlite, rispetto ai precedenti 366. Aggiunti 8 controlli delle protezioni della migrazione e 21 regressioni SQL sui profili.
- I casi locali delle protezioni simulano SELECT di tabella/colonna ereditato, verificano rifiuto e rollback, poi simulano grant a PUBLIC e grant di colonna ai ruoli API e verificano la loro rimozione. La policy RLS resta identica.
- Le 21 regressioni di `tests/004_profile_columns.sql` sono state eseguite anche su PostgreSQL remoto 17.12. Fixture circoscritte a identità, profili, calendari e membri sintetici dentro una transazione con rollback. Verificata l'assenza finale di utenti, profili e calendari della prova.
- 275 controlli Data API reali superati, comprendenti ID/nome leggibili, timestamp e SELECT star negati anche sul proprio profilo, estraneo/anonimo esclusi, seconda relazione ancora valida e revoca dell'ultima relazione usando lo stesso JWT. La relazione originale viene ripristinata solo nelle fixture per ripetere anche la regressione già esistente sulla revoca dei turni.
- Quattro account Auth sintetici e tutti i dati della prova API rimossi con assenza verificata. Nessuna credenziale o JWT scritto nei risultati condivisi o nei file.
- Superati 61 controlli sintattici JS/MJS e controllo del diff con gestione CRLF. Le copie di lavoro dei passi precedenti sono preservate.

Il numero dei controlli Data API comprende 10 letture di snapshot con aggiornamenti delle fixture in parallelo e può variare con la sovrapposizione delle richieste. Il precedente esito dei 253 controlli resta storico del primo collaudo. Le 334 asserzioni SQL originali non sono state integralmente rieseguite sul server; il gruppo aggiuntivo di 21 è stato eseguito. Rimangono aperte scadenza naturale dei JWT, prestazioni misurate e prove reali dell'applicazione già non confermate.

Per la regressione SQL completa usare `tests/run.sql` con `psql`; il runner locale esegue automaticamente anche il quarto gruppo e le protezioni della nuova migrazione. Il runner Data API aggiornato richiede tutte e quattro le migrazioni applicate. Applicazione su IndexedDB e cache v47 conservate. Nessun adattatore cloud, import cloud o pulizia fisica dei calendari di prodotto introdotti. La rimozione delle sole fixture sintetiche è parte del collaudo autorizzato.

## Migrazioni

Successiva decisione approvata, i profili condividono soltanto `user_id` e `display_name`. La nuova migrazione `20261222000400_profile_columns.sql` revoca SELECT di tabella e grant di colonna residui da PUBLIC e ruoli API, poi concede solo le due colonne ad `authenticated`. Conserva la policy RLS. Un controllo dei privilegi effettivi annulla la migrazione se rimangono permessi più ampi, anche ereditati. Le prime tre migrazioni conservano il contenuto applicato.

Le altre decisioni approvate sono nomi univoci per proprietario, import cloud inizialmente rigoroso e tombstone/ricevute minime. Il contratto di cancellazione resta da precisare prima della pulizia fisica. L'applicazione continua a utilizzare IndexedDB.

Applicare una volta, nell'ordine dei nomi, tramite il sistema di migrazioni scelto per l'ambiente. Ogni file ha una propria transazione. Una migrazione fallita viene annullata. Le tabelle nuove hanno RLS attiva e privilegi client revocati già nella prima migrazione, così uno stop fra migrazioni mantiene chiuso l'accesso.

| File | Contenuto |
| --- | --- |
| `migrations/20261222000100_calendar_schema.sql` | Schema privato, collation ICU, normalizzazione, enum, sette tabelle, vincoli, indici e revoca delle scritture client |
| `migrations/20261222000200_calendar_rls.sql` | Helper privati, policy di lettura, permessi per colonne e ruoli |
| `migrations/20261222000300_calendar_snapshot.sql` | RPC di sola lettura coerente `read_calendar_snapshot(calendar uuid)`, con privilegi invoker e RLS |
| `migrations/20261222000400_profile_columns.sql` | Profili leggibili soltanto per ID/nome, verifica grant diretti/PUBLIC/ereditati e policy RLS conservata |

Prerequisiti del progetto, ruolo di migrazione `postgres`, `auth.users`, `auth.uid()`, ruoli Supabase `anon`, `authenticated`, `service_role`, database UTF-8 e supporto ICU. Il primo file verifica identità e componenti Auth essenziali. Le definizioni si fermano se esistono già oggetti omonimi, evitando sostituzioni silenziose. Lo schema `turni_private` deve rimanere fuori dagli schemi esposti nella configurazione Data API.

Le migrazioni revocano anche CREATE su `public` ai ruoli client. Non cambiano credenziali, provider Auth, utenti esistenti, pubblicazioni Realtime o configurazione dell'app. Mancano ancora le RPC di scrittura del passo 4. Le future API di inizializzazione dell'account dovranno anche creare il profilo attraverso un percorso autorizzato.

## Dati e autorizzazioni

| Tabella | Contratto essenziale |
| --- | --- |
| `profiles` | Soli `user_id` e `display_name` leggibili dal titolare e dai collaboratori dei calendari attivi condivisi |
| `calendars` | Un proprietario autorevole, revisione dati, revisione accessi, origine UUID v4, timestamp e tombstone |
| `calendar_members` | Un ruolo editor/viewer per utente e calendario. Il ruolo owner deriva da `calendars.owner_id` |
| `shift_types` | ID testuali per calendario, sigla attiva univoca, archivio e ordinamento stabile |
| `shifts` | ID per calendario, riferimento composto alla tipologia, giorno/orari civili, durata positiva inferiore a 24 ore e ordinamento |
| `calendar_invitations` | Destinatario, ruolo, digest del token, scadenza, accettazione o revoca |
| `operation_receipts` | Identità dell'autore e operazione univoca, impronta del payload e risultato minimo |

Proprietario, editor e lettore possono leggere i dati dei calendari accessibili e i nomi dei collaboratori. Le email degli inviti sono visibili soltanto al proprietario. Ogni autore può leggere le proprie ricevute. I digest dei token e le impronte dei payload sono esclusi dai permessi di lettura delle colonne. Un lettore che effettua `SELECT *` sulle due tabelle riservate alle colonne consentite riceve un errore di permesso. Le future API dovranno specificare le colonne previste.

Le scritture dirette INSERT, UPDATE, DELETE e TRUNCATE sono negate a tutti i ruoli client, compresi proprietario ed editor. Il ruolo di appartenenza determina le autorizzazioni da verificare nelle RPC del passo 4. In questa fondazione anche `service_role` non riceve privilegi sulle tabelle. L'amministratore `postgres` conserva il percorso tecnico di migrazione e manutenzione.

`turni_private.calendar_role()` e `turni_private.can_read_profile()` leggono calendari e membri come `postgres`, con `search_path` vuoto e relazioni qualificate. Questo interrompe la ricorsione delle policy. L'identità viene da `auth.uid()` e non è un argomento scelto dal chiamante. Il proprietario degli helper deve mantenere BYPASSRLS o privilegi equivalenti. Le tabelle rimangono con RLS attiva senza FORCE RLS, coerentemente con questo modello. La RPC pubblica dello snapshot usa SECURITY INVOKER.

Riferimenti consultati per questi vincoli, [Supabase RLS e prevenzione della ricorsione](https://supabase.com/docs/guides/database/postgres/row-level-security), [sicurezza delle funzioni](https://supabase.com/docs/guides/database/functions), [PostgreSQL 17 RLS](https://www.postgresql.org/docs/17/ddl-rowsecurity.html).

## Esecuzione locale effettuata

Al momento delle verifiche SQL locali non erano disponibili `psql`, un server PostgreSQL, Docker o la CLI Supabase. Per quella verifica è stato scaricato il solo strumento esterno PGlite 0.6.4 con `pglite-icu-full` 0.1.1 in una cartella temporanea. La successiva installazione della CLI 3.8.0 e il dry-run remoto sono registrati nella sezione precedente. Nessuna dipendenza aggiunta al progetto. Il runner crea un database PostgreSQL in memoria, installa un supporto Auth minimo, applica le migrazioni ed esegue i test con rollback dei dati sintetici.

Il motore ha dichiarato PostgreSQL 19.0 compilato per WebAssembly. Le verifiche eseguono SQL e RLS nel motore PostgreSQL. Il supporto locale sostituisce soltanto tabella identità, ruoli di API e `auth.uid()` con la lettura delle claim impostate dai test. La verifica del token e i servizi Supabase richiedono l'ambiente reale.

Per ripetere su un altro PC, installare gli strumenti in una directory temporanea, poi passare quel percorso al runner. I comandi seguenti usano una directory esterna al repository.

```powershell
$sqlTools = Join-Path $env:TEMP 'turni-step2-sql'
npm install --prefix $sqlTools --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.6.4 @electric-sql/pglite-icu-full@0.1.1
node supabase/tests/run-local.mjs $sqlTools
```

Il runner non apre porte, non usa database persistenti e non effettua richieste di rete. Una prova fallita termina con uscita diversa da zero. L'installazione degli strumenti richiede la rete. [PGlite](https://pglite.dev/docs/), [supporto ICU](https://pglite.dev/docs/localesupport)

I risultati della tabella seguente sono quelli storici delle prime tre migrazioni. L'aggiornamento alla quarta migrazione è registrato nella sezione «Limitazione dei profili applicata e verificata».

| Verifica effettivamente eseguita | Esito |
| --- | --- |
| Applicazione sequenziale delle tre migrazioni | Superata |
| `001_rls.sql` | 257 controlli superati |
| `002_constraints.sql` | 53 controlli superati |
| `003_snapshot.sql` | 24 controlli superati |
| Confronti nomi SQL/JavaScript | 16 coppie superate |
| Confronti sigle SQL/JavaScript | 16 coppie superate |
| Totale assert e confronti | 366 superati |
| Rollback dei dati sintetici | Verificato |

I casi RLS comprendono proprietario, editor, lettore, estraneo, anonimo, ruolo autenticato senza subject e ruolo service privo di grant. Eseguono query su calendari, membri, profili, turni, tipologie, inviti e ricevute. Provano INSERT/UPDATE/DELETE/TRUNCATE negati, restrizioni per colonne, revoca di un membro, tombstone e tentativi di alterare il search path. Per distinguere privilegi e RLS, concedono temporaneamente DML e il normalizzatore al client in una transazione di test, verificano il blocco RLS e poi ripristinano i permessi.

Il caso di eliminazione di una tipologia usata accetta i codici SQLSTATE `23503` o `23001`, secondo la versione PostgreSQL, e richiede comunque il rifiuto della cancellazione. Durante lo sviluppo il motore 19 ha evidenziato questa differenza per ON DELETE RESTRICT.

## Verifiche su PostgreSQL/Supabase reale

Usare un database di collaudo dedicato con utenti sintetici. Il file `support/bootstrap-local.sql` è riservato al motore locale vuoto e deve rimanere fuori dalle migrazioni Supabase. Nel progetto reale sono già presenti Auth e ruoli.

I test SQL sono portabili tramite `psql` e assert SQL/PLpgSQL senza estensioni. Dopo l'applicazione delle migrazioni, eseguire il runner unico nella stessa sessione. L'URL viene fornito dall'ambiente esterno e non va salvato nel repository.

```powershell
psql -X --set=ON_ERROR_STOP=1 --dbname=$env:TURNI_SQL_TEST_URL --file=supabase/tests/run.sql
```

Ogni gruppo inizia una transazione con fixture e termina con ROLLBACK. Il runner locale JavaScript confronta anche le coppie Unicode con `Intl.Collator` e `toLowerCase` del proprio runtime. Per il confronto con l'ICU del progetto reale, eseguire le stesse coppie presenti in `tests/support/name-pairs.json` contro il database del progetto e confrontare con JavaScript. Le 16 coppie coprono i casi rappresentativi dichiarati, senza certificare tutti i caratteri Unicode.

Procedura di riferimento per l'ambiente reale, con esiti e parti residue indicati nel collaudo sopra:

1. Applicare le migrazioni con il ruolo effettivo del progetto e verificare versione PostgreSQL, UTF-8, ICU, ruoli, proprietari degli helper e privilegi ereditati. Attesi tre file applicati, sette tabelle protette e nessuna policy ricorsiva.
2. Eseguire `tests/run.sql`. Attesi 334 assert SQL superati e rollback delle fixture. Ripetere i confronti Unicode con l'ICU del progetto.
3. Tramite Auth e Data API reali provare proprietario, editor, lettore, estraneo e chiave pubblicabile senza sessione. Attesi gli stessi perimetri di lettura e rifiuto di tutte le scritture dirette. Provare anche token scaduti e logout. L'impostazione delle claim SQL nelle prove locali non verifica questa autenticazione.
4. Verificare che `turni_private` sia escluso dagli schemi esposti, che i digest non siano selezionabili e che la RPC pubblica sia disponibile soltanto agli utenti autenticati tramite i permessi previsti.
5. Controllare i piani delle query con un catalogo rappresentativo e gli indici su membri, date e riferimenti. Prestazioni e comportamento multiconnessione rimangono da misurare. Il passo 4 introdurrà e verificherà locking, revisioni e ricevute atomiche delle scritture.

## Decisioni prima dei passi successivi

Sono approvate le decisioni su nomi univoci per proprietario, profili condivisi minimi, import rigoroso e tombstone/ricevute minime. L'elenco seguente descrive il contratto complessivo e i dettagli ancora da precisare prima dei rispettivi passi:

- Calendario condiviso come stesso insieme di turni e un solo proprietario. Editor gestisce turni e tipologie, lettore consulta. Trasferimento proprietà e uscita dei membri richiedono API dedicate.
- Nomi univoci per proprietario fra calendari attivi. Nomi omonimi di proprietari diversi richiedono il proprietario visibile nella futura UI. Origini univoche nello stesso catalogo attivo del proprietario.
- Normalizzazione nomi con trim JavaScript, NFC e collation ICU `en-u-co-search-ks-level2`. Le sigle usano trim e lowercase Unicode, con confronto deterministico e senza aggiungere NFC. Il progetto reale deve superare i confronti prima del collegamento.
- Profili visibili ai collaboratori limitati a `user_id` e `display_name`, con timestamp esclusi dai grant client. Email Auth escluse dalle tabelle applicative. Inviti visibili al proprietario, ricevute minime visibili al loro autore anche dopo una revoca di appartenenza. Le future ricevute devono contenere esclusivamente risultati minimi autorizzati.
- Tipologie cloud complete e riferimenti obbligatori. Backup con tipologie mancanti o incomplete richiedono il trattamento esplicito già proposto nel piano. Questa fase non decide come correggerli.
- Date e orari civili, precisione al minuto, durata inferiore a 24 ore. Fusi orari, assegnazioni del personale e intervalli più lunghi richiederebbero una diversa specifica.
- Tombstone senza durata automatica di conservazione e ricevute conservate. L'eliminazione di account proprietari e lo svuotamento definitivo dei calendari richiedono ordine di trasferimento/pulizia. La pulizia delle ricevute deve rispettare il protocollo dei tentativi dall'esito incerto.
- Un invito ancora pendente occupa la chiave email anche dopo scadenza. La futura API dovrà revocarlo prima di crearne un altro. L'indice evita un controllo dipendente dall'orologio. L'accettazione deve verificare identità/email Auth e scadenza lato server.

I vincoli di riga e le chiavi esterne sono già presenti. Incremento atomico delle revisioni, controllo delle sovrapposizioni, immutabilità delle tipologie usate, creazione di nuove versioni, gestione del proprietario nei membri e scrittura idempotente delle ricevute restano nel passo 4. In questa fase i client possono soltanto leggere secondo RLS.

## Auth REST / Session Provider: checkpoint 23/12/2026

I moduli Auth REST e Session Provider sono isolati dall'applicazione; nessuna nuova migrazione o modifica ai grant. L'utente ha eseguito la regressione JavaScript completa: 779/779 superati, 0 fallimenti, 52329.0368 ms. Il dettaglio del contratto è in docs/cloud-plan.md, sezione 17. I precedenti 307 controlli Data API reali riguardano il lettore, non certificano il nuovo ciclo Auth.

Gate di collaudo ancora da eseguire: usare esclusivamente turni-dev e utenti sintetici, chiave pubblicabile per i moduli client e credenziale amministrativa solo per fixture/pulizia. Verificare conferma email, login, refresh, cambio account, catalogo/snapshot, logout e rifiuto del refresh token revocato. Non richiedere invalidazione immediata di JWT già emessi. Registrare esiti senza token, password o chiavi; eliminare utenti e verificare assenza di residui nelle tabelle interessate. Non modificare configurazione Auth o durata JWT del progetto per simulare la scadenza senza una decisione separata. Il runner dedicato e la sua esecuzione sono ancora da completare.

### Aggiornamento collaudo remoto del 23/12/2026

Esecuzione riferita dall'utente con CLI 3.8.0 sul progetto turni-dev (duksuhxqrdbzqojnbjku): cinque migrazioni allineate, regressione locale 779/779 (53057.3456 ms), runner run-api.mjs concluso con result passed, 320 controlli, cleanupComplete true e quattro account sintetici. PostgreSQL 17.12 UTF8, 32 confronti Unicode, 10 letture durante aggiornamenti concorrenti. Access token dopo logout: HTTP 200, coerente con validità residua del JWT; il controllo di revoca refresh è passato. Runner esteso al provider nel commit c2d9828.

Collaudo manuale separato con account sintetico non confermato: loginOk false, loginCode request-failed, contextAbsent true, catalogOk false, catalogCode session-required. Il risultato dimostra il rifiuto dell'accesso, non identifica autonomamente la causa HTTP precisa. L'utente ha confermato l'eliminazione dell'account dal pannello Auth; non è stata eseguita una verifica SQL indipendente dei residui di questo quinto account. Variabili d'ambiente temporanee rimosse. Nessuna nuova migrazione o modifica alle impostazioni Auth. Restano scadenza naturale JWT, comportamento browser/PWA, rete intermittente e prestazioni. Il collaudo non certifica ancora l'integrazione UI, le scritture o la cache cloud.

## Checkpoint integrazione applicativa — 24/12/2026

Il provider Auth REST è ora collegato al router applicativo in sola lettura, con lifecycle, scheduler e invalidazione dei contesti. Il dettaglio aggiornato è in docs/cloud-plan.md, sezione 18; le descrizioni di isolamento dei moduli nelle sezioni precedenti sono storiche.

Regressione JavaScript riferita dall'utente: 865/865 superati, zero fallimenti, 52626.123 ms. Tre nuovi test di integrazione (tests/cloud-lifecycle-integration.test.mjs, commit 0775ad5) usano i servizi effettivi con rete, orologio, persistenza locale e presentazione simulati. PWA v57. Nessuna nuova migrazione o modifica alle impostazioni Auth/RLS. I 320 controlli remoti e la pulizia delle quattro fixture del 23/12 restano l'ultima evidenza Supabase reale; non sono stati ripetuti in questa fase.

Restano UI di autenticazione, collaudo browser/Android/PWA, scadenza naturale, rete intermittente, prestazioni e verifica delle condizioni concorrenti non ancora esercitate. Owner, editor e viewer restano tutti in sola lettura fino all'introduzione delle RPC di scrittura autorizzate.

### Verifica Account v61

Regressione riferita dall'utente: 871/871, zero fallimenti. Aggiunti cinque casi mirati alla registrazione (trasporto, input, errori sanitizzati, doppio invio, validazione form). Esecuzione pendente. Prima di abilitare il recupero occorre definire callback PKCE o token hash monouso, URL consentiti, gestione sessione di recupero isolata e aggiornamento password; non usare token in cache o log. Google e Apple differiti. Collaudo reale: verificare conferma email, login, logout, tema, tastiera, focus, reduced motion e PWA installata. Non dichiarare completato il recupero o il collaudo senza esito.
