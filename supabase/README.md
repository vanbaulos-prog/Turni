# TURNI — Schema cloud, passo 2

## 017 — cancellazione atomica e capability runtime, NON applicata

Nuova `20261222001700_calendar_delete.sql`; 001–016 invariate. `delete_calendar(operation,calendar,expected_revision)` è owner-only, lock operazione → catalogo proprietario → riga calendario, revisione condivisa con save/rename, ricevuta minima nella stessa transazione. Elimina turni prima delle tipologie, poi inviti e membri; conserva la riga tombstone con etichetta neutra, origine sostituita, identità/proprietario/revisioni/timestamp richiesti dallo schema. Le ricevute pregresse restano minime e leggibili soltanto al proprio autore; replay dopo revoca riconosce l’esito storico senza leggere dati correnti. Nessuna scadenza o pulizia fisica di prodotto introdotta.

`calendar_action_capabilities()` è invoker/authenticated-only e abilita Elimina nel client solo quando 017 è effettivamente disponibile. Prima dell’applicazione, la risposta RPC-not-found mantiene Elimina disabilitato; Rinomina usa la 006 già presente. Errori di rete/capability non autorizzano scritture. Grant diretti/RLS invariati. Nessun comando remoto eseguito dall’assistente.

Test SQL nuovo scoperto automaticamente dal runner locale; Data API `--calendar-actions-only` usa JWT ordinari, adapter effettivo, account/calendari sintetici del runner, perdita di risposta **simulata dopo un vero HTTP**, conflitti/ruoli/replay/revoca e trigger di rollback strettamente limitato a calendario/operazione sintetici. Il trigger e la funzione sono rimossi in finally; il parent runner elimina ricevute/contenuti/tombstone/account delle proprie fixture e verifica l’assenza. La suite completa include questi controlli e richiede preflight 017 prima delle fixture. RLS non viene dimostrata usando l’amministratore: SQL amministrativo serve soltanto a fixture, fault injection e metadati/pulizia. I test non misurano contention con transazioni indipendenti né un guasto fisico di rete.

Comandi e procedura ordinata locale → dry run (solo 017) → applicazione da parte dell’utente → collaudo Data API → singola build/pubblicazione nel piano cloud §66. Non eseguire il nuovo collaudo remoto prima dell’allineamento della 017. Le sezioni seguenti registrano lo stato storico.

## Stato 016 comunicato e attivazione client v91

L'utente conferma **016 applicata e allineata su turni-dev**: 498 test mirati, 1433 applicativi, 1150 controlli SQL locali e 582 Data API superati per v90. Le istruzioni precedenti che mantenevano il profilo bloccato descrivono lo stato storico prima della distribuzione SQL. Il client v91 abilita profileEnabled per quel progetto; **nessuna modifica a 016 né nuova 017**, nessun push SQL necessario per la correzione.

Estesi `016_user_profile.sql` e `support/profile-api-cases.mjs`: JWT ordinari, grant effettivi/colonne minime, tabella privata non esposta, RLS/revoche, errori atomici e verifica Auth DB. L'opzione `--profile-only` e la suite Data API completa richiedono ora il preflight della 016; entrambe verificano la pulizia anche dei profili privati sintetici. Il runner completo esegue il profilo prima dei test che revocano membership/sessioni, ripristinando le relazioni di fixture utilizzate. Auth email_confirmed_at viene cambiato solo su una fixture sintetica per la prova negativa e ripristinato, mai su account reali. Amministrazione solo per fixture e verifica metadati/pulizia, non per dimostrare i permessi degli utenti. Nessun test o comando remoto eseguito dall'assistente. Comandi e sequenza frontend unica nel piano cloud §65.

## Stato storico v90 — migrazione 016 predisposta, prima dell’applicazione

`20261222001600_user_profile.sql` aggiunge la tabella privata RLS `turni_private.profile_details` e le sole RPC autenticate `read_my_profile`/`complete_my_profile`. Nessuna modifica alle migrazioni applicate o ai grant/policy di `public.profiles`: collaboratori solo user_id/display_name. Verifica email contro Auth DB; i metadata di registrazione sono una bozza privata recuperabile dopo accesso, mai un'etichetta pubblica automatica. `profileEnabled` rimane false nel client: nuova registrazione con profilo e Salva profilo non disponibili fino a distribuzione/attivazione esplicitamente autorizzate. Login e vecchie letture restano operativi.

Test locale predisposto: `node supabase/tests/run-local.mjs $sqlTools 016_user_profile.sql`; suite SQL completa con il comando senza selettore. Nessun test eseguito dall'assistente. Il bootstrap PGlite ora include email_confirmed_at/raw_user_meta_data per simulare il contratto Auth reale. Data API predisposta con `--profile-only` e preflight della 016 prima di creare fixture; non eseguirla prima di avere autorizzato/applicato la nuova migrazione in un altro incarico. Prova con JWT ordinari e rimozione di tutti i profili sintetici tramite la pulizia degli account del runner. Nessuna operazione remota eseguita qui. Contratto, gate, limiti e prove browser nel piano cloud §64.

## Creazione cloud dalla UI — v81 predisposta, da verificare

Esiti comunicati v80: **170 test mirati e 1296 complessivi superati**; 015 applicata e adattatore già collaudato con JWT reali. La UI ora offre Crea calendario agli autenticati tramite il solo cloudCreate: prompt del nome, tipologie standard, calendario privato vuoto e catalogo aggiornato dopo ricevuta. Non cambia automaticamente calendario; preserva bozze e Modifica. Verifica esito usa ID/payload originali; Riprova caricamento invia soltanto letture dopo conferma. Nessuna modifica SQL, Auth o IndexedDB, nessuna nuova operazione remota eseguita qui. Cache v81/60 risorse. Piano cloud §54: contratto, comandi locali e procedura browser con pulizia circoscritta al solo calendario sintetico. Nuovi test scritti senza eseguirli; nessuna build/server/browser/commit/push.

## Bootstrap/router della creazione — v80 predisposta, UI bloccata

L'utente comunica **46 test locali mirati, 1277 applicativi complessivi, 141 Data API mirati e 580 complessivi superati**, con cleanupComplete:true. La 015 resta applicata; nessun nuovo SQL o collaudo remoto richiesto da questo blocco.

Il provider e il router espongono la capability esplicita `cloudCreate`: preparazione asincrona con verifica ordinaria lazy, invio, replay dello stesso tentativo e rilettura senza nuova creazione dopo ricevuta. I risultati restano separati dalla selezione/pubblicazione applicativa. Crea cloud nella UI e il metodo legacy restano bloccati. Cache v80/59 risorse per l'import del modulo; strategia SW invariata. Nuovi test di integrazione scritti senza eseguirli, contratto e limiti nel piano cloud §53. Nessun comando remoto, build, server/browser, commit o push eseguito.

## Collaudo Data API dell'adattatore di creazione — predisposto, non eseguito

Esiti comunicati dall'utente per il blocco precedente: **36 test mirati dell'adattatore e 1272 applicativi complessivi superati**; RPC 015 applicata su turni-dev con **108 Data API mirati e 506 complessivi superati**. Il nuovo collaudo del client effettivo non è ancora eseguito.

`support/cloud-create-adapter-api-cases.mjs` usa il vero `createCloudCreateAdapter` con JWT ordinari verificati da Auth. Copre creazione privata, tipologie iniziali attive/archiviate e ordine, revisione zero, catalogo e snapshot reali, omonimi fra proprietari, nome duplicato, ID riutilizzato con payload diverso, cambio account e risposta tardiva. Un utente lettore di un calendario altrui può creare un calendario proprio; non può leggere quello privato di un altro proprietario. Scritture dirette e anonimo restano controlli negativi distinti.

Il probe condiviso ammette un solo endpoint di scrittura scelto fra salvataggio e creazione, più Auth/letture previste. Scarta o trattiene una **risposta di successo realmente ricevuta dopo il commit**: è una simulazione controllata della consegna persa/tardiva, non un guasto fisico di rete. Il replay deve conservare ID e corpo identici. Una rilettura fallita dopo conferma non deve ripetere la RPC. Il probe conserva in memoria soltanto i corpi sintetici per confronto, mai header/JWT; li cancella alla chiusura.

Il runner mantiene preflight sul progetto `duksuhxqrdbzqojnbjku`, 15 migrazioni e privilegi attesi. Setup e pulizia amministrativi non sono prove di autorizzazione: le operazioni verificate usano JWT ordinari. I calendari da eliminare sono ricavati dalle ricevute del run e dalla proprietà sintetica, non autorizzati dal solo ID della risposta HTTP. Il runner verifica poi l'assenza di fixture e account; richiedere `cleanupComplete:true` prima di considerare concluso il collaudo. Nessuna modifica ad applicazione, SQL, cache o UI: Crea resta bloccato. Dettagli nel piano cloud §52.

Comandi a cura dell'utente, prima locali:

```powershell
node --test tests/cloud-create-adapter-probe.test.mjs tests/cloud-save-adapter-probe.test.mjs tests/cloud-create-adapter.test.mjs
node --test
```

Poi collaudo remoto mirato e regressione completa, con la CLI già configurata esternamente al repository:

```powershell
$supabaseCli = '<percorso locale di supabase.exe>'
node supabase/tests/run-api.mjs $supabaseCli --create-adapter-only
node supabase/tests/run-api.mjs $supabaseCli
```

`--create-only` resta il collaudo della sola RPC; `--create-adapter-only` verifica la composizione client effettiva oltre ai preflight comuni. Senza selettore vengono eseguiti entrambi e le regressioni precedenti. Nessuna nuova migrazione da applicare. Nessun test, build, controllo sintattico, server/browser o comando remoto eseguito dall'assistente; nessun commit/push.

## Adattatore client di creazione isolato — verifiche da eseguire

La 015 è applicata su turni-dev: l'utente comunica **1236 test applicativi, 1135 controlli SQL locali, 108 Data API mirati e 506 complessivi superati**, fixture rimosse. Questi esiti aggiornano lo stato storico della sezione seguente, non verificano il nuovo adattatore.

Nuovi `src/services/cloud-create-adapter.js` e `tests/cloud-create-adapter.test.mjs`. Tentativo con ID/corpo immutabili, JWT ordinario verificato, replay esplicito dopo incertezza; ricevuta confermata conservata prima della rilettura. Un fallimento di catalogo/snapshot produce creazione confirmed con refresh fallito, mai una seconda RPC automatica. `readCreatedCalendar` ritenta soltanto le letture; logout/cambio account invalidano handle e pubblicazioni tardive. Nessuno storage per tentativi o dati cloud, nessuna integrazione nel singleton/provider applicativo, router o UI. Crea cloud resta bloccato; cache v79/58 risorse e SQL/IndexedDB invariati. Contratto completo e limite dopo reload nel piano cloud §51.

```powershell
node --test tests/cloud-create-adapter.test.mjs tests/cloud-read-adapter.test.mjs tests/cloud-save-adapter.test.mjs tests/cloud-session-provider.test.mjs tests/persistence-contract.test.mjs
node --test
```

Nessun test, build, controllo sintattico, server/browser, comando remoto o nuova fixture eseguiti dall'assistente. Nessun commit o push.

## Creazione cloud — migrazione 015 predisposta, non applicata né verificata

Esiti comunicati dall'utente: **1236 test applicativi superati**, collaudo browser positivo di Modifica cloud e persistenza della sessione; fixture sintetica rimossa con conteggi zero. Non attribuiti questi esiti ai nuovi test SQL/Data API, a screen reader o a PWA specifiche non confermate.

Nuova `20261222001500_calendar_create.sql`: `public.create_calendar(p_operation_id uuid, p_name text, p_shift_types jsonb default '[]')` crea un calendario privato del chiamante con UUID/origine server, revisione zero, tipologie iniziali validate e nessun turno. Ricevuta atomica minima `{ok:true,calendarId,revision:0}`, replay autore/ID/impronta, nomi univoci per proprietario e omonimi fra proprietari diversi. EXECUTE soltanto authenticated; scritture dirette e altre RLS invariate. Nessun collegamento ad adattatore, router o UI: Crea cloud resta bloccato; sessione, Modifica e IndexedDB invariati, cache ancora v79/58 risorse.

Nuovi test `015_calendar_create.sql` e `support/create-api-cases.mjs`, inclusa contesa HTTP, perdita di risposta simulata lato chiamante, rollback su ricevuta e pulizia limitata al run. Il segnaposto della fixture SQL comune usa ora `change-members`, non una ricevuta create-calendar incompleta. Nessuna modifica alle migrazioni applicate 001–014. `run-local.mjs` scopre già la 015; `run.sql` la include. `run-api.mjs` aggiunge `--create-only` e richiede 15 migrazioni/grant coerenti prima di creare account o fixture.

Prima eseguire localmente, a cura dell'utente:

```powershell
$sqlTools = Join-Path $env:TEMP 'turni-step2-sql'
node supabase/tests/run-local.mjs $sqlTools 015_calendar_create.sql
node supabase/tests/run-local.mjs $sqlTools
node --test
```

Solo dopo risultati locali e applicazione remota **separatamente autorizzata** della 015, i comandi futuri del collaudo reale sono:

```powershell
$supabaseCli = '<percorso locale di supabase.exe>'
node supabase/tests/run-api.mjs $supabaseCli --create-only
node supabase/tests/run-api.mjs $supabaseCli
```

Il runner crea e rimuove account e calendari sintetici; JWT ordinari per i permessi, nessuna credenziale da riportare. Non avviato qui, nessuna migrazione/fixture remota eseguita, nessun test/build/server/browser/commit/push. Censimento, contratto, errori, lock e limiti nel piano cloud §50.

## Stato corrente v79 — sessione ordinaria persistente, verifiche aperte

La sessione può ora essere conservata e ripristinata sul solo client `https://turni-cloud-dev.pages.dev`, con refresh/Auth `/user` prima di pubblicare catalogo e calendario. Storage separato dal recupero temporaneo, nessuna password, bozza o operazione incerta persistita; rotazione con Web Locks, invalidazione account/logout e revoca locale Supabase con esito remoto dichiarato. Il compromesso localStorage/XSS è esplicito e non sostituisce un futuro BFF HttpOnly. Nessuna modifica al progetto remoto, SQL, dati sintetici o IndexedDB. Cache v79/58 risorse, test scritti ma non eseguiti; contratto e prove manuali nel piano cloud §49. La conferma dell'utente su Modifica e dati dopo reload riguarda il client precedente, non questa revisione Auth. Non inviare email o creare nuove fixture per il collaudo.

## Correzione v78 — selezione applicativa del calendario

Il blocco di Modifica segnalato sulla v77 dipendeva dal mancato collegamento del calendario/ruolo al contesto applicativo dopo la lettura, non dai dati sintetici o dai privilegi SQL. Login/refresh e cambio calendario ora associano il catalogo letto al contesto prima della pubblicazione. Owner/editor mantengono soltanto Modifica turno; viewer e scritture generiche restano bloccati. Nessuna migrazione o operazione remota; conservare la fixture del §47 del piano cloud. Cache v78/57 risorse, test predisposti senza eseguirli. Sessione ordinaria ancora solo in memoria: reload richiede nuovo login; proposta di persistenza con BFF da approvare nel piano cloud §48, nessun token persistito in questo intervento.

## Stato corrente v77 — Modifica turno cloud abilitabile, da verificare

Esiti comunicati v76: **416 test mirati e 1183 complessivi superati**. Salva è ora collegato al writer esistente soltanto per modificare un turno cloud esistente come owner/editor del calendario attivo. Gli altri comandi cloud e il lettore restano bloccati. Nessun aggiornamento ottimistico: ricevuta confermata, replay originale per incertezza, riallineamento esplicito per conflitto. Nessuna modifica SQL/IndexedDB, nuova migrazione o operazione remota. Cache v77/57 risorse; test scritti senza eseguirli. Le sezioni precedenti che descrivono Salva disabilitato sono storiche. Contratto, comandi e procedura con una fixture sintetica (predisposizione/rimozione a cura dell'utente, non eseguite qui) nel piano cloud §47. Nessuna nuova prova JWT reale, browser o PWA dichiarata.

## Scelta proposta preparata / campi — v76, da verificare

Esiti comunicati v75: **406 test mirati e 1173 complessivi superati**. La scelta UI ora confronta valori custoditi e campi successivi; ripristino o nuova proposta non inviata richiedono conferma. Nessuna trasformazione di un tentativo incerto: resta solo replay originale. **Salva cloud ancora disabilitato.** Contratto nel piano cloud §46, cache v76/57 risorse; SQL e IndexedDB invariati, nessuna nuova operazione remota.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-edit-proposal.test.mjs tests/persistence-router-save.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/calendar-permissions.test.mjs tests/persistence-contract.test.mjs tests/calendar-selector.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Test scritti, non eseguiti dall'assistente. Nessun build, controllo sintattico, server, browser, comando remoto, commit o push.

## Audit verticale Modifica cloud — v75, abilitazione bloccata

Esiti comunicati v74: **400 test mirati e 1167 complessivi superati**. Corretti scarto implicito di bozze cloud all'uscita e invio di una proposta preparata diversa dai campi. Nessun nuovo ID nell'incertezza: replay invariato. **Salva cloud non abilitato** finché manca una scelta UI esplicita fra campi e proposta custodita divergenti. Piano cloud §45, cache v75/57 risorse. SQL, IndexedDB e altri comandi cloud invariati; nessuna operazione remota.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-edit-proposal.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/persistence-router-save.test.mjs tests/calendar-permissions.test.mjs tests/persistence-contract.test.mjs tests/calendar-selector.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Test scritti, non eseguiti dall'assistente. Nessun build, controllo sintattico, server, browser, comando remoto, commit o push.

## Riallineamento conflitto certo — v74, da verificare

Esiti comunicati per Verifica esito/v73: **215 test mirati e 1153 complessivi superati**. La nuova lettura/conferma di riallineamento usa il contratto snapshot esistente e prepara un nuovo ID/revisione, senza salvare automaticamente. Proposta e campi conservati; incertezza separata, solo replay originale. Salva cloud ancora disabilitato. Piano cloud §44, cache v74/57 risorse. Nessuna migrazione/operazione remota o nuova prova JWT reale.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-edit-proposal.test.mjs tests/calendar-permissions.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/persistence-router-save.test.mjs tests/persistence-contract.test.mjs tests/calendar-selector.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Test scritti, non eseguiti dall'assistente. Nessun build, controllo sintattico, server, browser, comando remoto, commit o push.

## Verifica esito incerto — v72, da verificare

Esiti comunicati della v71: **208 test mirati e 1145 complessivi superati**. Aggiunti stato accessibile e «Verifica esito» in Modifica, solo replay del tentativo custodito; avvisi specifici per uscita/logout/cambio contesto e ricarica esplicita. Nessun recupero dopo reload: accedere e riaprire il calendario per leggere lo stato prima di modificare ancora. Salva cloud disabilitato, nessun invio iniziale da UI abilitato. Piano cloud §43, cache v72/57 risorse; SQL e IndexedDB invariati.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-edit-proposal.test.mjs tests/calendar-permissions.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/persistence-router-save.test.mjs tests/persistence-contract.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Test scritti, non eseguiti dall'assistente. Nessun build, controllo sintattico, server, browser, comando remoto, commit o push.

## Controller Modifica — v71, Salva cloud disabilitato

Esiti comunicati per il custode precedente: **176 test mirati e 1136 complessivi superati**. Integrato solo il controller con API tecnica per proposta/invio/replay/ripristino; nessun comando cloud UI abilitato. Mancano ancora verifica dell'esito accessibile, riallineamento guidato e uscita incerta: piano cloud §42. Cache v71/57 risorse. SQL e IndexedDB invariati; nessun nuovo collaudo remoto.

```powershell
node --test tests/manual-types.test.mjs tests/cloud-edit-proposal.test.mjs tests/calendar-permissions.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/persistence-router-save.test.mjs tests/persistence-contract.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Test scritti, non eseguiti dall'assistente. Nessun build, controllo sintattico, server, browser, comando remoto, commit o push.

## Modifica cloud: solo custodia preliminare della proposta

Il bootstrap v70 ha superato **120 test mirati e 1124 complessivi** secondo il resoconto dell'utente. Il controller Modifica non conserva ancora l'handle di una risposta incerta: prima di abilitare qualsiasi comando è stato realizzato solo `cloud-edit-proposal.js`, isolato dall'app. Nessuna modifica SQL, IndexedDB, UI o cache (v70/56 risorse); nessuna nuova prova remota. Contratto, esiti conservati, abbandono e prossima integrazione nel piano cloud §41.

Test scritti, da eseguire localmente:

```powershell
node --test tests/cloud-edit-proposal.test.mjs tests/manual-types.test.mjs tests/cloud-writer-bootstrap.test.mjs tests/persistence-router-save.test.mjs tests/cloud-save-adapter.test.mjs tests/persistence-contract.test.mjs
node --test
```

Nessun test/build/controllo sintattico/server/browser/comando remoto avviato dall'assistente. Nessun commit/push.

## Bootstrap writer — v70, nuove verifiche pendenti

L'utente riferisce **89 test mirati e 1110 complessivi superati** per il router v69. Il bootstrap v70 collega ora il writer alla sessione verificata del provider ordinario e al percorso esplicito cloudSave, conservando read-only UI/API legacy. Non introduce nuove RPC o migrazioni: nessun dry run o collaudo remoto eseguito in questo intervento. Dettagli, invalidazione e limiti nel piano cloud §40. Cache v70 con 56 risorse; nessuna attivazione forzata.

Verifiche locali a cura dell'utente (test scritti, non eseguiti dall'assistente):

```powershell
node --test tests/cloud-writer-bootstrap.test.mjs tests/cloud-session-provider.test.mjs tests/cloud-provider-hardening.test.mjs tests/cloud-lifecycle-integration.test.mjs tests/persistence-router-save.test.mjs tests/persistence-router.test.mjs tests/cloud-save-adapter.test.mjs tests/authentication-lifecycle.test.mjs tests/persistence-contract.test.mjs tests/service-worker.test.mjs tests/static-artifact.test.mjs
node --test
```

Le sezioni v69 e precedenti sotto registrano il rispettivo stato storico; l'iniezione del writer è ora implementata, senza abilitazione dei controller. Nessun test/build/server/browser/comando remoto avviato, nessun commit/push.

## Router di salvataggio esplicito — v69, verifiche pendenti

Esiti comunicati dall'utente per il collaudo precedente: **1098 test applicativi, 112 controlli Data API mirati, 466 complessivi superati**, `cleanupComplete:true`. Il blocco qui sotto, originariamente predisposto al §38 del piano, è quindi collaudato secondo il resoconto ricevuto. Non sono risultati dei nuovi test del router.

Nuovo percorso opzionale `boundary.cloudSave`, con adattatore verificato iniettato in createApplicationPersistence/createPersistenceRouter. Non modifica l'applicazione predefinita, i controller o le guardie legacy cloud. Preparazione/invio/replay condividono lo stesso handle, revisione e payload; conferma pubblicabile solo nel contesto valido. Incertezza e conflitto non avanzano lo stato; nessun retry automatico. Contratto e limiti nel piano cloud §39. Cache v69, 55 risorse; nessuna modifica alle migrazioni.

Test locali, da eseguire a cura dell'utente:

```powershell
node --test tests/persistence-router-save.test.mjs tests/persistence-router.test.mjs tests/cloud-save-adapter.test.mjs tests/cloud-persistence.test.mjs tests/persistence-contract.test.mjs tests/authentication-lifecycle.test.mjs tests/service-worker.test.mjs
node --test
```

Nessun test, build, controllo sintattico o comando remoto eseguito dall'assistente. Nessun nuovo collaudo Data API del router rivendicato. Nessun commit/push.

## Collaudo Data API dell'adattatore isolato — predisposto, non eseguito

L'utente riferisce **67 test mirati e 1093 test complessivi superati** per l'adattatore isolato. RPC 014 già applicata e collaudata via Data API come riportato sotto. Questi esiti non certificano ancora il nuovo collaudo del modulo con rete reale.

Aggiunto `tests/support/cloud-save-adapter-api-cases.mjs` e selezione `--save-adapter-only` nel runner esistente. Riusa target turni-dev/duksuhxqrdbzqojnbjku, preflight 001–014 e privilegi, chiave pubblicabile/JWT ordinari in memoria e account sintetici già confermati del runner. SQL amministrativo prepara e rimuove soltanto un calendario dedicato e le appartenenze: nessuna prova di scrittura utente usa il ruolo admin. Nessun trigger/funzione o migrazione aggiunto da questo nuovo blocco.

Il modulo effettivo viene esercitato per salvataggi owner/editor, lettura coerente di dati/revisione, ordine/notte, replay dopo perdita simulata della risposta riuscita, conflitto e dinieghi lettore/estraneo. Un secondo controllo trattiene una risposta dopo il commit reale, verifica cambio account/Auth e rifiuto della pubblicazione tardiva. Non sono guasti fisici della rete. Il finally chiude le sessioni locali degli adattatori, rilascia i ritardi, attende i tentativi e rimuove/verifica tutte le righe dedicate; il runner continua a eliminare gli account sintetici e verificare i residui. Credenziali mai nei file/output, corpi sintetici solo in memoria per confronto del replay, header/JWT non registrati dal trasporto di prova.

Prima, verifiche **locali** da eseguire a cura dell'utente:

```powershell
node --test tests/cloud-save-adapter-probe.test.mjs tests/cloud-save-adapter.test.mjs tests/cloud-read-adapter.test.mjs tests/cloud-persistence.test.mjs tests/persistence-router.test.mjs
node --test
```

Il nuovo file locale verifica solo i meccanismi di perdita/ritardo con fetch finto: non crea utenti o fixture e non contatta Supabase. Collaudo **remoto successivo**, soltanto quando deciso dall'utente, con CLI già collegata al progetto di sviluppo:

```powershell
$supabaseCli = '<percorso locale di supabase.exe>'
node supabase/tests/run-api.mjs $supabaseCli --save-adapter-only
# Regressione Data API completa, quando desiderata
node supabase/tests/run-api.mjs $supabaseCli
```

Il selettore conserva preflight, verifiche Unicode, preparazione e pulizia del runner, eseguendo solo i nuovi casi dell'adattatore; senza selettore il nuovo blocco precede quelli esistenti, con fixture rimosse prima delle regressioni. Nessuna migrazione o dry-run necessario. Dettagli in `docs/cloud-plan.md` §38. Nessun test, build, server, browser o comando remoto eseguito dall'assistente; nessun difetto dell'adattatore dichiarato riprodotto o corretto senza esecuzione. Adattatore, router, UI, SQL e cache invariati. Nessun commit/push.

## Adattatore di salvataggio isolato — verifiche locali riferite dall'utente

Aggiornamento: 67 test mirati e 1093 complessivi superati secondo il resoconto dell'utente. Il nuovo collaudo reale dell'adattatore resta da eseguire; i comandi e lo stato di preparazione sotto descrivono l'incarico precedente.

L'utente riferisce 014 applicata/allineata su turni-dev, **1074 test applicativi, 1067 controlli SQL locali e 418 controlli Data API superati**, fixture rimosse. Non sono nuove esecuzioni dell'assistente.

Solo microintervento client: `src/services/cloud-save-adapter.js`, fabbrica createCloudSaveAdapter che compone il lettore esistente e aggiunge prepareSaveAttempt / saveCalendarState(handle) / replaySaveAttempt(handle). Non è importato dal provider applicativo, non è nel precache e non è collegato a persistenza/router/UI: entrambi i blocchi di scrittura esistenti restano invariati. Nessun aggiornamento SQL, IndexedDB o cache necessario per questo modulo isolato.

Ogni tentativo contiene in memoria un payload canonico immutabile e UUID stabile; non conserva JWT nel relativo handle. Risposta incerta: nessuna conferma e nessuna nuova operazione automatica; il replay riusa identici body, ID e revisione. Reautenticazione verificata dello stesso utente può risolvere il tentativo con JWT nuovo; cambio account, logout o invalidate lo rendono inutilizzabile. Nessuna cache offline persistente o recupero del tentativo dopo reload. Contratto completo e limiti in `docs/cloud-plan.md` §37.

Test mirati controllati e guardie della sola lettura, da eseguire a cura dell'utente:

```powershell
node --test tests/cloud-save-adapter.test.mjs tests/cloud-read-adapter.test.mjs tests/cloud-persistence.test.mjs tests/persistence-router.test.mjs
node --test
```

Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito. Nessuna prova del nuovo adattatore con JWT/rete reali dichiarata; i 418 controlli riferiti riguardano il backend già collaudato. Nessun commit o push.

## RPC atomica dello snapshot — collaudo riferito dall'utente

Aggiornamento: 014 applicata/allineata; 1074 test applicativi, 1067 controlli SQL locali e 418 controlli Data API superati, fixture rimosse secondo il resoconto dell'utente. Lo stato di preparazione sotto descrive l'incarico precedente.

L'utente riferisce 013 applicata/allineata su turni-dev, **1074 test applicativi, 1011 controlli SQL locali e 381 controlli Data API superati**, cleanupComplete:true. Non sono nuove esecuzioni dell'assistente.

Nuova migrazione `20261222001400_calendar_snapshot_save.sql`: `public.save_calendar_snapshot(p_operation_id uuid, p_calendar_id uuid, p_expected_revision bigint, p_shift_types jsonb, p_shifts jsonb) -> {ok:true, revision}`. EXECUTE solo authenticated; la 013 autorizza proprietario/editor attuali e legge il vecchio snapshot dal server sotto lock. Validatori 007–012, mapping righe, singolo incremento e ricevuta sono nella stessa transazione. Replay identico restituisce il risultato storico senza scrivere; payload diverso con ID già confermato o revisione obsoleta producono PT409. App/adattatore e UI restano in sola lettura.

Il writer accetta soltanto i campi persistibili: tipi id/code/description/color/archived; voci id/typeId/kind/startTime/endTime/endDate. Proprietà extra rifiutate, non scartate. Archived omesso significa false, endDate è derivato dall'intervallo, campi all-day null e giornate vuote non producono colonne/righe temporali: la lettura restituisce la forma canonica SQL già esistente. Nessun dato del calendario (nome/origine/proprietario/access_revision) cambia salvo revision/updated_at. Regole, rollback, storico e limiti in `docs/cloud-plan.md` §36.

Test nuovi predisposti, non eseguiti. Con gli strumenti PGlite esterni già installati:

```powershell
$sqlTools = Join-Path $env:TEMP 'turni-step2-sql'
# SQL mirati
node supabase/tests/run-local.mjs $sqlTools 014_calendar_snapshot_save.sql
# SQL completo
node supabase/tests/run-local.mjs $sqlTools
# Suite applicativa
node --test
```

Prima risultati locali, poi valutazione del dry-run: nessun comando remoto eseguito. Per la futura anteprima sono attesi solo 20261222001400_calendar_snapshot_save.sql e target turni-dev / duksuhxqrdbzqojnbjku; nessuna applicazione automatica autorizzata.

Il runner Data API richiede ora 001–014 e verifica i grant prima di account/fixture. Aggiunto `--snapshot-save-only`; selezioni precedenti conservate. Solo dopo un'eventuale applicazione autorizzata della 014 e caricamento dello schema PostgREST:

```powershell
$supabaseCli = '<percorso locale di supabase.exe>'
node supabase/tests/run-api.mjs $supabaseCli --snapshot-save-only
node supabase/tests/run-api.mjs $supabaseCli
```

`support/snapshot-save-api-cases.mjs` usa JWT ordinari per proprietario/editor, lettore, estraneo e anonimo; verifica commit/replay, conflitti, archivio/versioni, storico invariato, notti/ordine, rollback reale della RPC e retry dopo rollback/revoca. SQL amministrativo prepara soltanto calendario e storico sintetico e un trigger/funzione con nome univoco e filtro sulla sola ricevuta della prova, per indurre errore dopo le scritture. Trigger, funzione, ricevute, righe e calendario sono rimossi e la loro assenza verificata; gli account sono quelli già gestiti dal runner. Nessuna chiave o JWT nei file/output.

Due richieste HTTP parallele verificano gli esiti ma non garantiscono contesa sui lock; il risultato di una chiamata riuscita viene ignorato per modellare la perdita della risposta, senza guasto di trasporto reale. Prestazioni, timeout/disconnessioni reali e concorrenza con revoca sotto barriera restano aperti. Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito dall'assistente; nessun account/fixture remoto creato. Nessuna modifica ad app, IndexedDB, recupero, cache o migrazioni applicate; nessun commit/push.

## Preparazione privata del salvataggio — collaudo riferito dall'utente

Aggiornamento: 013 applicata/allineata; 1074 test applicativi, 1011 controlli SQL locali e 381 controlli Data API superati, cleanupComplete:true secondo il resoconto dell'utente. Lo stato di preparazione sotto descrive l'incarico precedente.

L'utente riferisce 012 applicata/allineata su turni-dev, **1074 test applicativi, 944 controlli SQL locali e 357 controlli Data API superati**, cleanupComplete:true. Non sono nuove esecuzioni dell'assistente.

Nuovo solo blocco: `20261222001300_snapshot_save_attempt.sql`. La funzione privata `prepare_calendar_snapshot_save(operation_id, calendar_id, expected_revision, shift_types, shifts)` serializza autore/operazione, restituisce una ricevuta storica identica se presente, oppure blocca calendario, verifica proprietario/editor e revisione, legge lo snapshot corrente sul server e invoca 012 (che compone 007–011). **Non salva dati, non incrementa revisioni e non inserisce ricevute.** Il risultato prepared è un contesto interno per una futura scrittura nella stessa transazione, non un successo o una prenotazione durevole.

Il nuovo vincolo limita le ricevute save-calendar a `{ok:true, revision}` con revisione positiva sicura e calendario non nullo. Non riscrive ricevute preesistenti: quelle incompatibili fanno fallire la migrazione. Rinomina e migrazioni applicate restano invariate. Contratto completo, hash, lock, retry e limiti in `docs/cloud-plan.md` §35.

Localmente, con gli strumenti PGlite esterni già installati:

```powershell
$sqlTools = Join-Path $env:TEMP 'turni-step2-sql'
# SQL mirati
node supabase/tests/run-local.mjs $sqlTools 013_snapshot_save_attempt.sql
# SQL completo
node supabase/tests/run-local.mjs $sqlTools
# Suite applicativa
node --test
```

I test SQL simulano una scrittura senza cambi di contenuto con aggiornamento revisione/ricevuta in una funzione temporanea, poi il replay dopo risposta scartata. Non sono la futura RPC o una prova di perdita HTTP reale. La fixture di ricevuta in 002_constraints.sql è adeguata al nuovo formato minimo; il test conserva la stessa verifica di protezione dalla pulizia fisica.

Come richiesto: prima risultati locali, poi valutazione del dry-run. Nessun comando remoto eseguito. Per l'eventuale anteprima successiva sono attesi solo 20261222001300_snapshot_save_attempt.sql e target turni-dev / duksuhxqrdbzqojnbjku. Nessuna autorizzazione ad applicarla automaticamente.

Il runner Data API richiede ora 001–013 **prima** di creare account o fixture e controlla i privilegi effettivi della preparazione. Aggiunto `--save-attempt-only`, mentre `--rename-only` resta selezione della rinomina; senza selettore vengono eseguiti entrambi i blocchi e le regressioni precedenti. Solo dopo un'eventuale applicazione autorizzata della 013, usando il percorso CLI già in uso:

```powershell
$supabaseCli = '<percorso locale di supabase.exe>'
node supabase/tests/run-api.mjs $supabaseCli --save-attempt-only
node supabase/tests/run-api.mjs $supabaseCli
```

Questi casi Data API con JWT ordinari verificano assenza del wrapper pubblico, schema privato escluso, scritture dirette negate, lettura RLS di una ricevuta minima sintetica su tombstone e hash non leggibile. La sola ricevuta viene preparata via SQL amministrativo e rimossa/verificata prima delle regressioni precedenti; non viene dichiarata un commit reale. Il runner già esistente prepara quattro account confermati senza email e li elimina verificando i residui. Credenziali in memoria, output sanitizzato. Non prova ancora un salvataggio autorizzato via Data API: quella RPC non esiste.

Nessun test, build, controllo sintattico, server, browser o comando remoto eseguito in questo incarico. Nessuna modifica ad app, adattatore readonly, IndexedDB, recupero o cache. Nessun account/fixture remoto creato dall'assistente, commit o push.

## Confronto privato dei turni — collaudo riferito dall'utente

Aggiornamento: 012 applicata/allineata; 1074 test applicativi, 944 controlli SQL locali e 357 controlli Data API superati, cleanupComplete:true secondo il resoconto dell'utente. Lo stato di preparazione sotto descrive l'incarico precedente.

L'utente riferisce 011 applicata su turni-dev, fixture remote rimosse e **1074 test applicativi, 905 controlli SQL locali e 358 controlli Data API superati**. Non sono nuove esecuzioni dell'assistente.

Nuova migrazione `20261222001200_shift_transition_validation.sql`: `turni_private.validate_snapshot_shift_transition(p_old_types jsonb, p_old_shifts jsonb, p_new_types jsonb, p_new_shifts jsonb) -> jsonb`. Deriva gli ID candidati sul server e invoca 010; non riceve una lista di candidati. Riusa 011 e quindi 007–009 su entrambi gli snapshot. Il vecchio stato dovrà essere letto dal server sotto lock nella futura RPC, non scelto dal client.

I turni aggiunti o con data/typeId/kind/intervallo cambiati sono candidati; le rimozioni no. Le variazioni di posizione sono rilevate ma non bastano a rendere candidato un turno, evitando che riordini o compattazione degli indici impongano una pulizia dello storico. EndDate esplicito o inferito con uguale intervallo è equivalente solo per il confronto: nessun input viene riscritto. Output interno con candidateIds, addedIds, modifiedIds, removedIds e orderChangedIds; non è una ricevuta pubblica. Contratto, esempi e limiti in `docs/cloud-plan.md` §34.

`tests/012_shift_transition_validation.sql` è registrato in `tests/run.sql` e rilevato automaticamente dal runner PGlite. I test sono predisposti, non eseguiti. Con gli strumenti esterni già installati:

```powershell
$sqlTools = Join-Path $env:TEMP 'turni-step2-sql'
# SQL mirati
node supabase/tests/run-local.mjs $sqlTools 012_shift_transition_validation.sql
# SQL completo
node supabase/tests/run-local.mjs $sqlTools
# Suite applicativa
node --test
```

Come richiesto, prima verifiche locali e poi valutazione del dry-run remoto. Nessun comando remoto eseguito o nuova applicazione autorizzata in questo incarico. Quando si valuterà l'anteprima, attesi target turni-dev / duksuhxqrdbzqojnbjku e soltanto `20261222001200_shift_transition_validation.sql` pendente. Nessun test, build, controllo sintattico, server o browser avviato; nessun commit/push o account/fixture remoto creato. Funzione privata senza EXECUTE per PUBLIC e ruoli API; nessuna RPC pubblica, scrittura, modifica all'app o alla cache. Runner Data API invariato.

## Transizioni delle tipologie private — collaudo riferito dall'utente

Aggiornamento: 011 applicata; 1074 test applicativi, 905 controlli SQL locali e 358 controlli Data API superati, fixture remote rimosse secondo il resoconto dell'utente. Lo stato di preparazione sotto descrive l'incarico precedente.

L'utente riferisce migrazioni 001–010 allineate su turni-dev, fixture rimosse e collaudo della 010 positivo: **849 controlli SQL locali, 1074 test applicativi e 357 controlli Data API reali**. Non sono nuove esecuzioni dell'assistente.

Nuova migrazione `20261222001100_type_transition_validation.sql`: `turni_private.validate_snapshot_type_transition(p_old_types jsonb, p_old_shifts jsonb, p_new_types jsonb, p_new_shifts jsonb) -> void`. Protegge ID/sigla/descrizione/colore delle tipologie referenziate nel vecchio snapshot anche se i turni vengono rimossi nella stessa proposta; consente archiviazione e nuova versione con ID distinto. Le attive non referenziate possono essere modificate o eliminate; le archiviate richiedono riattivazione prima di modifica/eliminazione. I nuovi riferimenti ad archiviate sono rifiutati, le relazioni storiche turno/tipologia possono restare. Riattivazione e riuso sigle rispettano il catalogo 007.

Riusa 009/007 e 008 su entrambi gli snapshot, senza normalizzarli, riscriverli o leggere dati applicativi. EXECUTE negato a PUBLIC e ruoli API; nessuna RPC pubblica. Il futuro chiamante dovrà leggere il vecchio snapshot dal server sotto lock: non fidarsi di dati vecchi forniti dal client. Il modello non conserva un contatore permanente di utilizzo né una parentela fra versioni: regole, limiti e differenze rispetto ai vincoli SQL in `docs/cloud-plan.md` §33.

`tests/011_type_transition_validation.sql` è registrato in `tests/run.sql` e rilevato automaticamente dal runner PGlite. I test nuovi non sono stati eseguiti. Con gli strumenti esterni già installati:

```powershell
$sqlTools = Join-Path $env:TEMP 'turni-step2-sql'
# SQL mirati
node supabase/tests/run-local.mjs $sqlTools 011_type_transition_validation.sql
# SQL completo
node supabase/tests/run-local.mjs $sqlTools
# Suite applicativa
node --test
```

Solo anteprima remota, senza applicazione:

```powershell
if ((Get-Content 'supabase/.temp/project-ref' -Raw).Trim() -ne 'duksuhxqrdbzqojnbjku') {
  throw 'Progetto Supabase inatteso'
}
npm exec --yes --package=supabase@3.8.0 -- supabase db push --dry-run --remote
```

Nell'anteprima del blocco tipologie era attesa soltanto `20261222001100_type_transition_validation.sql`, ora riferita applicata; per il nuovo intervento prima verifiche locali, poi valutazione dell'anteprima della dodicesima migrazione. Il dry-run non esegue il contenuto SQL. PGlite non prova configurazione PostgREST/JWT, concorrenza o lettura del vecchio stato sotto lock da parte di una RPC non ancora implementata.

## Sovrapposizioni private — collaudo riferito dall'utente

Aggiornamento: 001–010 allineate; 849 controlli SQL locali, 1074 test applicativi e 357 controlli Data API reali superati, fixture rimosse secondo il resoconto dell'utente. Lo stato di preparazione sotto descrive l'incarico precedente.

L'utente riferisce migrazioni 001–009 allineate su turni-dev, fixture rimosse e collaudo della 009 positivo: **800 controlli SQL locali, 1074 test applicativi e 357 controlli Data API reali**. Non sono nuove esecuzioni dell'assistente.

Nuova migrazione `20261222001000_shift_overlap_validation.sql`: `turni_private.validate_snapshot_overlaps(p_shift_types jsonb, p_shifts jsonb, p_candidate_ids jsonb) -> void`. Il terzo argomento è un array obbligatorio di ID esistenti, distinti ed esatti: seleziona i candidati da confrontare con ogni altra voce, esclusa se stessa. Tutti gli ID controllano l'intero snapshot; una lista vuota conserva eventuali sovrapposizioni storiche senza dispensare dai controlli strutturali/temporali. È la distinzione di findShiftConflicts(), non un'autorizzazione per il client a decidere cosa non controllare: la futura RPC dovrà determinare i candidati sul server.

Riusa la 009, che chiama la 007, e il blocco temporale 008. Nessuna normalizzazione, scrittura o confronto delle versioni. Funzione privata senza EXECUTE per PUBLIC o ruoli API; nessun wrapper pubblico o modifica all'app/cache. Differenze reali dal JavaScript e semantica dei candidati in `docs/cloud-plan.md` §32.

Nuovo test `tests/010_shift_overlap_validation.sql`, registrato in `tests/run.sql` e rilevato automaticamente dal runner PGlite. I test sono da eseguire; nessun test, build, controllo sintattico o comando remoto avviato dall'assistente. Con gli strumenti esterni già installati:

```powershell
$sqlTools = Join-Path $env:TEMP 'turni-step2-sql'
# SQL mirati
node supabase/tests/run-local.mjs $sqlTools 010_shift_overlap_validation.sql
# SQL completo
node supabase/tests/run-local.mjs $sqlTools
# Suite applicativa
node --test
```

Solo anteprima remota, senza applicazione:

```powershell
if ((Get-Content 'supabase/.temp/project-ref' -Raw).Trim() -ne 'duksuhxqrdbzqojnbjku') {
  throw 'Progetto Supabase inatteso'
}
npm exec --yes --package=supabase@3.8.0 -- supabase db push --dry-run --remote
```

Nell'anteprima del blocco sovrapposizioni era attesa soltanto `20261222001000_shift_overlap_validation.sql`, ora riferita applicata; per il nuovo dry-run seguire la sezione dell'undicesima migrazione. Il dry-run non esegue il contenuto SQL. PGlite non prova configurazione reale degli schemi Data API/JWT, concorrenza o tempi su grandi snapshot. Nessun nuovo limite di quantità/dimensione introdotto.

## Identità e ordine privati — collaudo riferito dall'utente

Aggiornamento: 001–009 allineate; 800 controlli SQL locali, 1074 test applicativi e 357 controlli Data API reali superati, fixture rimosse secondo il resoconto dell'utente. Lo stato di preparazione sotto descrive l'incarico precedente.

L'utente riferisce migrazioni 001–008 allineate su turni-dev e collaudo della 008 positivo: **745 controlli SQL locali, 1074 test applicativi e 357 controlli Data API reali**. Non sono nuove esecuzioni dell'assistente.

Nuova migrazione `20261222000900_shift_identity_order_validation.sql`: funzione privata `validated_snapshot_shift_layout(p_shift_types jsonb, p_shifts jsonb)`, che valida identità e associazione alla data e restituisce soltanto `(id text, day date, type_id text, position integer)`. Riusa la 007 per catalogo/riferimenti e il parser della 008 per le date, compresi giorni vuoti. Posizione derivata dall'indice dell'array, ID univoci nell'intero snapshot. Nessun aggiornamento dell'input o tabella. Non è un salvataggio o una proiezione completa dei campi del turno.

Le voci non possono dichiarare day, date o position alternativi, nemmeno null o uguali alla fonte canonica: chiave della mappa e indice sono le sole fonti. I campi aggiuntivi diversi da questi rimangono invariati e non sono oggetto di un mapping completo. Contratto, confronto locale/SQL e limiti in `docs/cloud-plan.md` §31. Nessun confronto con vecchi dati, intervallo, sovrapposizione o versione; niente RPC pubblica o UI cloud. EXECUTE negato ai ruoli API e PUBLIC, con verifica dei privilegi effettivi. Migrazioni precedenti, IndexedDB, recupero e cache invariati.

`tests/009_shift_identity_order_validation.sql` è registrato in `tests/run.sql` e scoperto automaticamente dal runner PGlite. I test nuovi non sono stati eseguiti. Con gli strumenti esterni già installati:

```powershell
$sqlTools = Join-Path $env:TEMP 'turni-step2-sql'
# SQL mirati
node supabase/tests/run-local.mjs $sqlTools 009_shift_identity_order_validation.sql
# SQL completo
node supabase/tests/run-local.mjs $sqlTools
# Suite applicativa
node --test
```

Solo anteprima remota, senza applicazione:

```powershell
if ((Get-Content 'supabase/.temp/project-ref' -Raw).Trim() -ne 'duksuhxqrdbzqojnbjku') {
  throw 'Progetto Supabase inatteso'
}
npm exec --yes --package=supabase@3.8.0 -- supabase db push --dry-run --remote
```

Nell'anteprima del blocco identità/ordine era attesa soltanto `20261222000900_shift_identity_order_validation.sql`, ora riferita applicata; per il nuovo dry-run seguire la sezione della decima migrazione. Il dry-run non esegue il corpo SQL. Il runner Data API resta invariato. PGlite non verifica la configurazione reale degli schemi esposti da PostgREST.

## Date e intervalli privati — collaudo riferito dall'utente

Aggiornamento: 001–008 allineate; 745 controlli SQL locali, 1074 test applicativi e 357 controlli Data API reali superati, secondo il resoconto dell'utente. Lo stato di preparazione sotto descrive l'incarico precedente.

Esito del blocco 007 riferito dall'utente: **619 controlli SQL locali, 1074 test applicativi e 357 controlli Data API reali superati**, fixture rimosse e migrazioni 001–007 allineate su turni-dev. Non sono esecuzioni dell'assistente.

Nuova migrazione `20261222000800_shift_interval_validation.sql`: parser privato delle date civili esatte 0001..9999, calcolo di un intervallo tsrange semiaperto senza fuso e validazione temporale della mappa turni. Nessun salvataggio, controllo fra turni, verifica di versioni, wrapper public o EXECUTE per ruoli API. Non cambia migrazioni applicate, applicazione, IndexedDB, recupero o cache. Confronto delle regole, limiti e confini in `docs/cloud-plan.md` §30. Il rifiuto cloud dell'anno 0000 è una decisione approvata; il locale rimane invariato.

Il test `tests/008_shift_interval_validation.sql` è registrato in `tests/run.sql`; il runner locale lo scopre automaticamente. Tutti i nuovi test sono da eseguire: nessun test, build, controllo sintattico o comando remoto avviato dall'assistente.

Con gli strumenti PGlite esterni già installati:

```powershell
$sqlTools = Join-Path $env:TEMP 'turni-step2-sql'
# Test SQL mirati
node supabase/tests/run-local.mjs $sqlTools 008_shift_interval_validation.sql
# Suite SQL completa
node supabase/tests/run-local.mjs $sqlTools
# Suite applicativa
node --test
```

Anteprima remota, senza applicazione:

```powershell
if ((Get-Content 'supabase/.temp/project-ref' -Raw).Trim() -ne 'duksuhxqrdbzqojnbjku') {
  throw 'Progetto Supabase inatteso'
}
npm exec --yes --package=supabase@3.8.0 -- supabase db push --dry-run --remote
```

Nell'anteprima del blocco temporale era attesa soltanto `20261222000800_shift_interval_validation.sql`, ora riferita applicata; per il nuovo dry-run seguire la sezione della nona migrazione. Il dry-run non esegue il contenuto SQL. PGlite non verifica la configurazione reale degli schemi esposti da PostgREST; i test controllano anche privilegi effettivi ed esecuzione negata alle tre funzioni per anon, authenticated e service_role. Il runner Data API precedente rimane invariato.

## Validatori privati, blocco 1 — collaudo riferito dall'utente

Aggiornamento: 007 applicata e allineata; 619 controlli SQL locali, 1074 test applicativi e 357 controlli Data API reali superati, fixture rimosse, secondo il resoconto dell'utente. Le istruzioni e lo stato di preparazione sotto descrivono l'incarico precedente.

L'utente ha riferito l'esito positivo della rinomina: **1074 test applicativi, 510 controlli SQL locali e 355 controlli Data API reali**, fixture rimosse e migrazioni 001–006 allineate. Non sono nuove esecuzioni dell'assistente.

Nuovo intervento limitato a `20261222000700_snapshot_type_validation.sql`: `turni_private.validate_snapshot_type_data(p_shift_types jsonb, p_shifts jsonb) -> void`. Valida catalogo tipologie e riferimenti typeId, senza cambiare input o tabelle. Non valida ancora date, ID dei turni, intervalli, sovrapposizioni o versionamento: **non è un validatore completo dello snapshot**. Nessuna RPC pubblica, grant client, modifica a rinomina, app, IndexedDB, recupero o cache. Contratto, confronto locale/SQL, decisioni aperte e blocchi successivi in `docs/cloud-plan.md` §29.

La funzione SECURITY INVOKER è nello schema privato, con search_path vuoto ed EXECUTE revocato a PUBLIC, anon, authenticated e service_role. Il grant USAGE esistente di authenticated, necessario agli helper RLS, resta invariato. La migrazione controlla anche i privilegi effettivi ereditati. Nessun wrapper nello schema public o modifica alle impostazioni degli schemi esposti.

Il test `tests/007_snapshot_type_validation.sql` è registrato in `tests/run.sql`; il runner PGlite lo individua automaticamente e confronta anche la funzione effettiva con trim/toLowerCase JavaScript sulle 16 coppie Unicode esistenti. Non sono stati eseguiti test, controlli sintattici, build o comandi remoti per questo blocco.

Con gli strumenti PGlite esterni già installati:

```powershell
$sqlTools = Join-Path $env:TEMP 'turni-step2-sql'
# Solo il nuovo file, dopo applicazione delle migrazioni in memoria
node supabase/tests/run-local.mjs $sqlTools 007_snapshot_type_validation.sql
# Suite SQL completa
node supabase/tests/run-local.mjs $sqlTools
# Suite applicativa
node --test
```

Solo anteprima remota, senza applicazione:

```powershell
if ((Get-Content 'supabase/.temp/project-ref' -Raw).Trim() -ne 'duksuhxqrdbzqojnbjku') {
  throw 'Progetto Supabase inatteso'
}
npm exec --yes --package=supabase@3.8.0 -- supabase db push --dry-run --remote
```

Nell'anteprima del blocco 1 era attesa soltanto `20261222000700_snapshot_type_validation.sql`, ora riferita applicata; per il nuovo dry-run seguire la sezione dell'ottava migrazione. Il dry-run non esegue il corpo SQL. PGlite verifica SQL, privilegi e rollback nel motore locale; non dimostra l'esclusione dello schema nella configurazione Data API reale. Il runner Data API della rinomina rimane invariato e richiede le sei migrazioni del proprio contratto, non la settima privata.

## Rinomina atomica isolata — collaudo riferito dall'utente

Esito successivo riferito dall'utente: 1074 test applicativi, 510 controlli SQL locali e 355 controlli Data API reali superati, fixture rimosse e migrazioni 001–006 allineate. La preparazione originaria era stata svolta senza eseguire verifiche dall'assistente. Contratto completo in `docs/cloud-plan.md` §28. Applicazione, router di sola lettura, IndexedDB, recupero v68 e cache restano invariati.

La nuova RPC `rename_calendar(p_operation_id uuid, p_calendar_id uuid, p_expected_revision bigint, p_name text)` richiede un JWT authenticated e il proprietario attuale per una nuova operazione. Restituisce soltanto `{ok:true, changed:boolean, revision:number}`. Il replay del medesimo tentativo restituisce l'esito storico anche dopo la perdita dell'accesso. `read_calendar_operation_receipt(p_operation_id uuid)` restituisce soltanto gli identificativi dell'operazione/calendario, il tipo e questo risultato; `null` non prova che una richiesta ancora pendente sia fallita. Non restituisce il nome o il contenuto corrente. Nessun comando cloud è collegato alla UI.

I test SQL aggiunti sono `tests/006_calendar_rename.sql`; i casi Data API sono in `tests/support/rename-api-cases.mjs`. Il runner reale richiede ora tutte le sei migrazioni **prima di creare account o fixture**. `--rename-only` mantiene preflight, verifica Unicode, creazione/pulizia e soli casi della rinomina; senza selettore esegue anche le regressioni Data API precedenti. Le asserzioni di autorizzazione usano JWT ordinari, mentre la CLI amministrativa serve solo a metadati, preparazione, perdita sintetica della proprietà e pulizia. Gli account vengono creati già confermati, senza email.

Comandi da eseguire a cura dell'utente, dalla radice del repository; gli strumenti PGlite esterni devono essere già installati come descritto sotto:

```powershell
$sqlTools = Join-Path $env:TEMP 'turni-step2-sql'
node supabase/tests/run-local.mjs $sqlTools 006_calendar_rename.sql
node supabase/tests/run-local.mjs $sqlTools
node --test
```

Anteprima remota, senza applicazione:

```powershell
if ((Get-Content 'supabase/.temp/project-ref' -Raw).Trim() -ne 'duksuhxqrdbzqojnbjku') {
  throw 'Progetto Supabase inatteso'
}
npm exec --yes --package=supabase@3.8.0 -- supabase db push --dry-run --remote
```

Nell'anteprima originaria era attesa soltanto `20261222000600_calendar_rename.sql`, ora riferita applicata; per il nuovo dry-run seguire la sezione della settima migrazione. Il vincolo sulle ricevute preesistenti di rinomina e i controlli dei privilegi effettivi possono interrompere l'applicazione; nessuna correzione automatica o riscrittura dei dati è prevista. Il dry-run non esegue il corpo SQL.

Solo dopo revisione e successiva applicazione autorizzata della sesta migrazione, impostare `$supabaseCli` al percorso del binario CLI già utilizzato e avviare:

```powershell
$supabaseCli = '<percorso locale di supabase.exe>'
node supabase/tests/run-api.mjs $supabaseCli --rename-only
node supabase/tests/run-api.mjs $supabaseCli
```

Collaudo positivo riferito dall'utente con fixture rimosse, nei conteggi riportati sopra. PGlite non verifica Auth/JWT/PostgREST o la contesa fra connessioni. Le coppie di richieste HTTP parallele verificano gli esiti ma, senza barriera, non dimostrano l'effettiva sovrapposizione sui lock. Restano aperte la contesa deterministica con due connessioni e la revoca concorrente durante l'attesa; la perdita della proprietà nei test è sequenziale. La risposta persa è modellata ignorando una risposta riuscita, senza interrompere realmente il trasporto. Non si attribuiscono al collaudo prove ulteriori non confermate.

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
### Tipologie ed eliminazione turno — client v94

Non richiedono una migrazione aggiuntiva: riutilizzano `save_calendar_snapshot` (014) e i validatori privati 007–012. Nessuna modifica alle migrazioni applicate 001–017. Il test locale `014a_type_and_delete_flows.sql` verifica creazione/versione/archiviazione/riattivazione/rimozione di tipologie, eliminazione per ID, storia invariata, rollback e replay; viene incluso automaticamente dal runner completo.

Il runner Data API include `support/type-delete-api-cases.mjs` nel percorso `--snapshot-save-only` e nella regressione completa. Tutte le prove di accesso usano JWT ordinari; SQL amministrativo solo per relazioni sintetiche, revoca e pulizia tramite il runner esistente. La risposta persa è simulata scartando una risposta HTTP reale, non è un guasto fisico di rete. Questi nuovi test sono predisposti, **non eseguiti**. Nessun dry run o push SQL necessario per distribuire il client v94. Contratto e procedura manuale in `docs/cloud-plan.md`, §68.

Correzione del collaudo v94: l’utente riferisce arresto nella matrice permessi su `owner reads expected operation_receipts scope`, con 370 controlli precedenti e `cleanupComplete:true`; non è un esito positivo dell’intera suite. Il nuovo flusso tipi/turni lascia fino al cleanup finale ricevute proprie degli account sintetici creati nella stessa esecuzione. La vecchia query actor-only le contava insieme alla ricevuta riservata della matrice. Ora lettura e tentativi DML della matrice usano l’ID operazione riservato e tutti gli attori di fixture; la risposta deve contenere esattamente una riga, con autore uguale al JWT e ID operazione atteso. Non si filtrano righe lato client: un leak RLS continua a fallire. Grant, policy, controlli delle colonne private, cleanup e dati applicativi invariati; nessuna cancellazione aggiunta. Regressione locale senza rete in `tests/api-receipt-scope.test.mjs`, scritta senza eseguirla. Il collaudo remoto resta da ripetere a cura dell’utente.

### Audit integrale del runner v94, dopo il secondo arresto

Esiti comunicati prima dell’audit: 185 mirati, 1507 applicativi e 1247 SQL locali superati; seconda suite Data API interrotta su `owner adapter catalog scope`, fase read adapter, con 483 controlli precedenti e cleanup riuscito. Nessuna pubblicazione della v94 ancora confermata. La causa è la composizione delle fasi sullo stesso gruppo di nuovi account sintetici: calendari/ricevute lasciati dalle fasi precedenti, non dati preesistenti di utenti reali. Audit completo e tabella delle fasi in `docs/cloud-plan.md`, §69.

I cataloghi di read adapter, provider, create adapter/RPC e azioni ora sono confrontati integralmente per ID e accesso atteso su tutte le fixture tracciate. Non si ignorano righe estranee o proprietari non autorizzati; omonimi selezionati per ID solo dopo il confronto completo. Revoca non significa catalogo necessariamente vuoto, cambio account non significa necessariamente una sola riga. Matrice base rafforzata con identità esatte oltre ai conteggi; snapshot principale vincolato a ID/origine. Nessuna modifica alle policy o alle migrazioni.

Il cleanup finale verifica marcatore Auth/email/ID del run e proprietà degli ID tracciati prima dei DELETE; rifiuta account precedenti, calendari altrui o calendari posseduti ma non tracciati. Ripete la guardia nella transazione di cancellazione. Non rimuove dati reali o ricevute di altri autori. Nessun comando remoto eseguito dall’assistente; nuovo cleanup e suite completa ancora da collaudare. Nessuna nuova cache o build necessaria per questo audit del solo runner.

Nuovo supporto puro `tests/support/api-fixture-scope.mjs` e regressione locale `../tests/api-fixture-scope.test.mjs`, inclusa la fase read del runner con adattatore effettivo e trasporto controllato. Test scritti **senza eseguirli**. Un solo ciclo locale e poi una sola suite completa sul progetto già collegato, senza ripetizioni dei selettori:

```powershell
node --test tests/api-fixture-scope.test.mjs tests/api-receipt-scope.test.mjs tests/cloud-create-adapter-probe.test.mjs tests/cloud-save-adapter-probe.test.mjs
node --test
# Solo dopo risultati locali positivi; $supabaseCli è il binario già configurato.
node supabase/tests/run-api.mjs $supabaseCli
```

Esito atteso: `result:passed` **e** `cleanupComplete:true`; il totale dei controlli cambia per le nuove asserzioni e non va confrontato con una costante. Nessuna migrazione o dry run richiesti. Le simulazioni locali non dimostrano RLS ospitata, fault fisici di rete o assenza di residui nel database remoto.
