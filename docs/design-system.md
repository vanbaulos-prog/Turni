# TURNI — Design System e visione progettuale

**Tipologie cloud ed eliminazione turno v94, implementate da verificare:** owner/editor di un calendario attivo possono gestire le tipologie secondo le regole locali e chiedere l’eliminazione nominativa di un turno esistente. Viewer e contesto vuoto restano in sola lettura. Ogni intento usa uno snapshot completo immutabile e una ricevuta della RPC 014: nessuna modifica ottimistica di dati/revisione. Esito incerto → solo Verifica esito; conflitto certo → confronto esplicito, nuova base e proposta preparata senza invio. I campi successivi sono conservati. Tipologie usate/versioni archiviate non perdono contenuti storici o riferimenti; “usata” indica i riferimenti attuali, non una cronologia permanente degli utilizzi. Recuperi statici accessibili, conferme W-D e focus contestuale esistenti, nessun nuovo parametro motion. Cache v94/69 risorse; nessuna nuova migrazione. V93 approvata dall’utente; test v94 scritti senza eseguirli, prove browser/PWA ancora aperte. Contratto completo al piano cloud §68.

**Dialogo post-creazione v93, implementato da verificare:** sostituisce la scelta persistente v92 con il dialogo W-D esistente «Calendario creato. Vuoi aprirlo adesso?». Azioni Apri nuovo calendario / Resta nel calendario attuale, oppure Resta nell’elenco senza selezione. Compare una sola volta per operazione dopo ricevuta e rilettura; Esc e backdrop equivalgono a Resta. Apri passa dal cambio calendario con guardie bozze dopo il rilascio del coordinatore di creazione; nessuna attesa dell’animazione. Il backdrop è un’opzione del solo dialogo richiesto, non cambia le altre conferme. Focus nativo, blur, reduced motion e parametri Material invariati. Cache v93/67 risorse; piano cloud §67, test scritti senza eseguirli.

**Azioni calendario cloud v92, implementate da verificare:** owner-only Rinomina (006) ed Elimina (nuova 017), menu W-M desktop e sheet AndroidX mobile esistenti, conferme W-D senza nuovi parametri. Elimina rimane chiusa fino alla capability runtime della 017; nessuna attivazione basata soltanto sul ruolo. Esiti statici accessibili separano incertezza/Verifica esito, commit/rilettura e successo. Dopo creazione verificata compaiono sempre Apri il nuovo calendario e Resta nel calendario attuale oppure Resta nell’elenco; nessun cambio automatico. Eliminare l’ultimo calendario cloud è ammesso, a differenza dell’ultimo locale: stato vuoto con Crea calendario, nessun fallback IndexedDB. Guardie di bozze/sessione conservate. Cache v92/67 risorse. Contratto, sequenza SQL/frontend e prove residue al piano cloud §66. Esiti v91 comunicati: 1442 applicativi, 1153 SQL, 609 Data API e browser positivo per profilo/⋮/Inserimento; nuovi test non eseguiti.

**Correzione v91 e profilo attivo, da verificare:** 016 applicata/allineata secondo l'utente; abilitato il gate per progetto della registrazione e del profilo, senza cambi SQL. Ripristinata la visibilità del dettaglio dopo lo stato cloud vuoto; Aggiungi/Modifica conservano i permessi owner/editor. La guardia in cattura permette il solo ⋮ di lettura nel catalogo corrente, senza concedere scritture cloud Rinomina/Elimina. Header e dati privati ripuliti al cambio sessione; modifiche pendenti del profilo protette dal refresh di background. Nessun nuovo effetto o token. Cache v91/63 risorse. Risultati v90 riferiti: 498 mirati, 1433 applicativi, 1150 SQL e 582 Data API; build riuscita, poi tre problemi browser segnalati. Nuovi test non eseguiti. Cause e verifica unica dei tre percorsi nel piano cloud §65.

**Profilo/navigazione/catalogo v90, da verificare:** due destinazioni Calendario/Impostazioni, Tipologie subordinata con controller/bozza esistenti e ritorno alle Impostazioni; Statistiche soltanto direzione futura senza destinazione inattiva. Header con nome pubblico DB e iniziali, ripuliti al cambio sessione. Nome/cognome privati e nome visualizzato condiviso; nuova registrazione/profilo predisposti ma invio/salvataggio bloccati fino a distribuzione e autorizzazione della migrazione 016. Con cloud senza calendari, stato vuoto con Crea e nessun fallback locale. Dopo creazione confermata e riletta, scelta esplicita Apri/Resta. Catalogo con un solo ⋮ per riga: menu desktop senza blur e sheet AndroidX mobile con blur/tinte esistenti, pulsanti e focus nativi. Rinomina/Elimina cloud disabilitati, azioni locali conservate. Contratto completo e limiti nel piano cloud §64. Cache v90/63 risorse; test scritti senza eseguirli, nessuna nuova verifica browser/PWA dichiarata.

**Correzione disponibilità Completa v89, da verificare:** il wrapper applicativo del coordinatore espone ora busy; il controller ricalcola disabled per il cloud dalle guardie correnti anche dopo il ripristino degli stati dei controlli. Risolta la sequenza v88 in cui open, eseguito sotto lock senza busy esposto, rilasciava prematuramente il proprio blocco e il ripristino rimetteva un vecchio disabled=true ormai non più aggiornato. showDay sincronizza la disponibilità in qualsiasi giornata. Owner/editor validi possono completare prima dell'ultimo giorno; invio, incertezza, conflitto e divergenza restano bloccanti. Nessuna modifica a salvataggi, permessi, IndexedDB o motion. Cache v89/61 risorse. Test predisposti senza eseguirli, incluso il coordinatore e il ripristino reali dell'app; causa e contratto nel piano cloud §63.

**Inserimento cloud v88 abilitato, da verificare:** capacità specifica per owner/editor di un calendario cloud attivo con revisione valida; canWrite resta false. Aggiungi nel dettaglio e nell'Elenco vuoto conduce al modulo esistente. Completa chiede conferma prima di preparare/inviare; custode, verifica dell'incertezza, riallineamento e scelta sulla divergenza rimangono obbligatori. Nessun nuovo ID durante incertezza, nessun invio automatico dopo confronto o modifica. Bozza protetta anche prima del primo tentativo. Dopo conferma sono pulite solo le voci inviate ancora identiche; residui accessibili e salvabili con un nuovo tentativo soltanto dopo altra conferma esplicita, oppure uscita protetta. Completamento/ritorno usano il percorso v87. Modifica, Crea e IndexedDB invariati; Tipologie, eliminazioni e altri comandi cloud non integrati restano bloccati. Cache v88/61 risorse. Esiti v87 comunicati: 441 test mirati e 1398 complessivi; test nuovi scritti senza eseguirli. Audit, limiti e procedura sintetica nel piano cloud §62.

**Percorso di completamento Inserimento v87, da verificare:** una ricevuta confermata nel contesto corrente, applicata per la prima volta e senza bozza/campi residui, mostra la schermata esistente di completamento e abilita soltanto il ritorno contestuale al calendario. Dati/revisione applicati una volta; pulizia limitata alle voci inviate ancora identiche. Modifiche successive restano nell'editor con protezioni all'uscita. Replay storico non ripete la presentazione o il focus. Errori, conflitti, incertezza e base cambiata non completano. **Completa inserimento cloud e ingresso normale restano disabilitati**: questo collegamento non autorizza il primo invio. Shared Axis X e ritorno al giorno selezionato riutilizzano i percorsi esistenti; fallback quando manca il controllo d'origine. Cache v87/61 risorse. Esiti v86 comunicati: 433 test mirati e 1390 complessivi; nuovi test non eseguiti. Contratto nel piano cloud §61.

**Scelta divergenza Inserimento v86, da verificare:** due azioni esplicite nel riepilogo: Ripristina tentativo preparato e Rivedi con i valori correnti. Confronto di tutte le giornate, notturni e campi non aggiunti nel dialogo W-D esistente. Ripristino confermato sostituisce la sola bozza e azzera i campi pendenti, mantenendo l'ID; revisione confermata valida i valori correnti e prepara un nuovo ID solo per un tentativo mai inviato. Nessun invio automatico, nessun turno remoto modificato. In uncertain restano esclusivamente il replay originale e le guardie di uscita. Completa cloud resta bloccato: collegamento al ritorno al calendario ancora aperto. Cache v86/61 risorse. Esiti v85 comunicati: 431 test mirati e 1381 complessivi; nuovi test non eseguiti. Contratto nel piano cloud §60.

**Audit Inserimento v85, da verificare:** Completa cloud resta disabilitato, anche per owner/editor. Una proposta preparata divergente dalla bozza o dai campi visibili non può essere inviata dal controller (`insert-proposal-diverged`); bozza, focus e tentativo restano conservati. La verifica di un esito incerto continua invece a usare il payload originale, senza incorporare modifiche successive. Supporting text statico nel riepilogo esistente, nessuna nuova coreografia. Mancano ancora la scelta UI esplicita per la divergenza e il collegamento del completamento cloud al ritorno al calendario. Cache v85/61 risorse. Esiti v84 comunicati dall'utente: 527 mirati e 1379 complessivi; test v85 scritti senza eseguirli. Audit e procedura circoscritta nel piano cloud §59.

**Riallineamento Inserimento v84, da verificare:** dopo conflitto certo, Riallinea proposta rilegge il calendario e confronta base caricata, stato remoto e bozza sui giorni interessati, con data finale dei notturni. Annulla non altera base/bozza; Conferma adotta solo la base remota e prepara un nuovo ID sulla revisione letta, senza invio. Collisioni, identità o tipologie incompatibili bloccano la preparazione e lasciano modificabile la sola bozza locale. Incertezza conserva solo il replay originale, mai riallineamento. Dialoghi W-D esistenti, supporting text immediato, nessun nuovo parametro motion. **Ingresso normale e Completa inserimento cloud restano bloccati**. Cache v84/61 risorse. Esiti v83 comunicati: 172 test mirati e 1367 complessivi; nuovi test non eseguiti. Contratto e limiti nel piano cloud §58.

**Recupero Inserimento v83, da verificare:** UI Verifica esito sul solo tentativo incerto, con replay originale, stato statico e annunci immediati fuori dalle copie motion. Nessun nuovo tentativo/ID dai comandi di recupero. Bozza e campi successivi conservati; applicazione unica dopo ricevuta nel contesto corrente. Indietro non riavvia l'editor durante l'incertezza; uscita/cambio calendario/account/logout richiedono conferma con possibile commit remoto e perdita dell'handle, reload esplicito per rileggere. Conferme W-D esistenti, nessuna nuova coreografia. **Ingresso normale e Completa inserimento cloud restano bloccati**: il riallineamento UI manca ancora. Cache v83/61 risorse. Esiti v82 comunicati: 494 test mirati e 1361 complessivi; test nuovi non eseguiti. Contratto nel piano cloud §57.

**Collegamento tecnico Inserimento v82, da verificare:** il controller compone il custode tramite cloudBoundary e conserva bozza, campi e handle per save/replay espliciti. Ricevuta valida nel contesto corrente precede applicazione unica di turni/revisione; dalla bozza vengono rimosse solo le voci inviate ancora identiche nella medesima data. Campi e nuove voci restano disponibili. Il conflitto consente una lettura di confronto senza installazione o nuovo invio. **Accesso e Completa inserimento cloud restano bloccati nella UI**: mancano comandi visibili Verifica esito, conferma del riallineamento e uscita incerta. Nessuna nuova presentazione o coreografia; locale, Modifica e Crea cloud invariati. Cache v82/61 risorse per l'import del custode. Esiti precedenti comunicati: 302 test mirati e 1349 complessivi; nuovi test non eseguiti. Contratto e limiti nel piano cloud §56.

**Esito v81 comunicato dall'utente:** creazione cloud verificata nel browser, calendario ancora nel catalogo dopo refresh, fixture rimossa con conteggi zero; **1309 test applicativi superati**. Modifica turno cloud funzionante. Non attribuiti questi esiti ai casi specifici di incertezza, screen reader, PWA o prestazioni non confermati. Il successivo primo blocco Inserimento è soltanto un custode isolato, fuori dal grafo applicativo: snapshot completo additivo, tentativo stabile/replay e applicazione esplicita solo dopo ricevuta e verifica della base. **Inserimento cloud resta disabilitato**, nessuna variazione visiva/motion; cache v81/60 risorse invariata. Nuovi test scritti senza eseguirli, contratto e passi ancora mancanti nel piano cloud §55.

**Flusso UI v81, da verificare:** Crea calendario cloud è disponibile in Impostazioni per un account autenticato, anche senza calendari o se viewer di calendari altrui. È una capacità di creazione privata separata da canWrite: non abilita Inserimento, Tipologie, rinomina/eliminazioni o altre scritture. Nome nel prompt W-D esistente; tipologie iniziali standard come nel percorso locale, nessun turno. Ricevuta precede conferma; Verifica esito ripete lo stesso tentativo incerto, Riprova caricamento ripete solo letture dopo conferma. Stato/annunci immediati e statici, nessuna nuova coreografia. Aggiornato soltanto il catalogo, senza aprire automaticamente il calendario né sostituire bozze. Uscita guidata, guardia nativa al reload, recupero tramite elenco dopo perdita del contesto; gli handle non sono persistiti. Cache v81/60 risorse, contratto e prova sintetica nel piano cloud §54. I 170 test mirati/1296 complessivi comunicati dall'utente riguardano il precedente collegamento v80; i nuovi test sono scritti ma non eseguiti.

**Collegamento tecnico v80, da verificare:** capability `applicationPersistence.cloudCreate` separata dai comandi legacy/UI. Il provider ordinario collega l'adattatore di creazione solo alla prima preparazione esplicita, senza una nuova sessione Auth né richieste aggiuntive nel normale login/Modifica. Tentativi in memoria legati a sessione e contesto applicativo; replay identico per incertezza, ricevuta confermata distinta dalla rilettura di catalogo/snapshot. Nessuna selezione automatica o pubblicazione di dati: il chiamante deve controllare `cloudCreate.isCurrent(result)` e `refresh.ok`. Cambio contesto invalida le capacità precedenti; un commit remoto può comunque esistere. **Crea cloud resta non utilizzabile dalla UI**, Modifica turno e IndexedDB invariati. Nessuna modifica visiva/motion; cache v80/59 risorse perché cloud-create-adapter.js entra nel grafo applicativo. Esiti del precedente adattatore comunicati dall'utente: 46 test locali mirati, 1277 complessivi, 141 Data API mirati e 580 complessivi, cleanupComplete:true. Le nuove integrazioni non sono ancora verificate. Contratto e limiti nel piano cloud §53.

**Stato corrente v79, da verificare:** sessione ordinaria persistente sul solo client HTTPS cloud di sviluppo, con informativa Account, restore verificato dal server, rotazione serializzata fra schede e logout esplicito. localStorage conserva solo credenziali ordinarie e metadati indispensabili: password, recupero temporaneo e tentativi incerti esclusi. Rischio XSS/Web Storage esplicitato, BFF HttpOnly ancora futuro e non equivalente a questa soluzione statica. Browser senza storage/coordinamento usano memoria con avviso o falliscono esplicitamente se non possono pulire i dati precedenti. Cambio account/logout esterno cancella la vecchia presentazione e i dialoghi, senza nuove coreografie. Modifica cloud e IndexedDB invariati. Cache v79/58 risorse, nuovi test non eseguiti; contratto, fonti, limiti PWA e procedura manuale nel piano cloud §49. L'utente conferma Modifica e persistenza del dato sul client precedente; non è una verifica della nuova persistenza Auth.

**Correzione v78, da verificare:** il calendario cloud letto viene ora associato al contesto applicativo con ID e ruolo prima di mostrare i comandi. La v77 pubblicava lo snapshot senza selezionare il contesto, mantenendo quindi Modifica bloccata anche per il proprietario. Login/refresh e apertura di un altro calendario ora usano la selezione corrente; owner/editor conservano la sola capacità Modifica turno, viewer e altri comandi restano bloccati. Nessun cambiamento visivo/motion o persistenza Auth: il reload continua a perdere la sessione solo in memoria. Contratto, causa e proposta BFF da approvare nel piano cloud §48. Cache v78/57 risorse; test scritti senza eseguirli, fixture remota conservata. Esiti v77 comunicati: 430 mirati/1197 complessivi e build riuscita; non certificano la correzione v78.

**Stato corrente v77, da verificare:** Salva cloud abilitabile soltanto in Modifica di un turno esistente per owner/editor del calendario attivo, con identità/revisione/contesto validi. Capacità separata da `canWrite`: lettori e altri comandi cloud restano bloccati. Campi e proposta preparata devono coincidere; incertezza ammette solo replay originale, conflitto richiede riallineamento esplicito senza invio automatico. Ricevuta confermata nel contesto corrente precede aggiornamento e completamento; nuovi campi durante l'attesa restano una bozza visibile. Riutilizzati supporting text, dialoghi W-D e Shared Axis X già approvati, nessun nuovo parametro. Cache v77/57 risorse. L'utente riferisce 416 test mirati e 1183 complessivi superati per v76; nuovi test v77 scritti ma non eseguiti. Contratto e procedura sintetica nel piano cloud §47; le descrizioni di sola lettura/disabilitazione delle revisioni precedenti sono storiche. Restano aperte prove browser, accessibilità nativa e PWA.

**Revisione corrente v68, non verificata:** callback senza codice o malformato rifiutato senza cancellare una richiesta locale preesistente; pagehide/ritorno dopo quel rifiuto non ne assumono la proprietà. Nuovo codice callback-empty e messaggio recuperabile, form sempre nascosto e nessun Auth per input invalido. Annullamento di flussi attivi, nuovo invio, scadenza e consumo monouso invariati. Cache v68, 55 risorse. Causa, censimento delle invalidazioni e test predisposti nel piano cloud §27; nessun test/build/browser dell'assistente.

**Revisione corrente v67, non verificata:** dettagli tecnici di recupero con soli codici allowlist e aggiornamento locale non consumante, visibili nel flusso di invio e nel callback. Messaggi distinguono pendente/fallito/limitato/invalidato e verifier assente/scaduto/malformato/consumato. Contesto privo di tracce esplicitamente non confermato, senza attribuzione certa a un'altra scheda. Un solo riepilogo di codici nello stesso sessionStorage, nessuna credenziale, cronologia o persistenza condivisa. Contratto completo e prossima prova email singola nel piano cloud §26. Nessuna nuova animazione, spostamento focus per i dettagli o aggiornamento applicativo automatico. Cache v67, 55 risorse; 1054/1054 della v66 è esito precedente riferito dall'utente, non verifica questa revisione. Nessun test/build/browser dell'assistente.

**Revisione corrente v66, non verificata:** Crea account ha una modalità dedicata con Ripeti password; login con un solo campo. Recupero riutilizza la conferma esistente. Errori associati ai campi, focus al primo errore e feedback testuale di robustezza puramente consultivo (consiglio 15 caratteri), aggiornato per categoria senza pronunciare la password. Nessun punteggio o promessa di sicurezza, limite di lunghezza/composizione client o blocco dell'incolla. Requisiti server autorevoli, configurazione effettiva non verificata; proposta dashboard nel piano cloud §25. Password manager, errori server e sessione temporanea conservati. Cache v66, 55 risorse; nessuna animazione aggiunta e nessun test/build/browser eseguito. Il checkpoint v65 sotto è storico; 1037/1037 test superati dall'utente prima di questa revisione, non la certificano.

**Revisione corrente v65 (non verificata):** invio recupero PKCE abilitato esclusivamente su `https://turni-cloud-dev.pages.dev`, callback esatto `/recovery/`; esclusi GitHub Pages, localhost e altre origini. Cache v65, 54 risorse, attivazione differita e motion invariati. Hosting e redirect Supabase dichiarati configurati dall'utente, non verificati dall'assistente. Il checkpoint v64 e i precedenti blocchi dell'invio riportati sotto sono storici e superati solo su questa origine. Nessuna prova email/browser/PWA o screen reader attestata. Contratto e procedura nel piano cloud §24.

**Checkpoint precedente v64:** 54 risorse, rete prima e shell installata come fallback offline (piano cloud §23). La suite precedente eseguita dall'utente ha superato 1026/1026 test; non verifica la v64 o la v65. L'invio era bloccato. I riferimenti delle fasi precedenti sono storici. Verifiche reali ancora aperte.

## 1. Autorità, ambito e stato

Questo documento, formalizzato nella Fase 9.9.2, è la fonte progettuale condivisa per le implementazioni presenti e future. Le regole si applicano ai nuovi interventi; le difformità esistenti si affrontano incrementalmente nel perimetro approvato. Non è richiesta una migrazione generale preventiva.

**Decisione vincolante della Fase 9.9.4a:** TURNI adotta il Material Motion System come standard normativo per tutta l'applicazione. È obbligatorio consultare anche [motion-specification.md](motion-specification.md): per movimento, gesture, coreografie e parametri prevale sulle precedenti scelte locali riportate qui. La regola si applica retroattivamente; la correzione del codice richiede comunque un incarico autorizzato. Il presente documento mantiene i contratti visivi, architetturali e accessibili; la specifica motion centralizza fonti, pin e ricette evitando duplicazioni.

La Fase 9.9.1 è approvata tecnicamente. La direzione qui descritta aggiorna la lettura progettuale dell'audit: l'espressività e la qualità dell'esperienza sono obiettivi del prodotto e non vanno escluse in base alla sua categoria utilitaria.

### Come leggere la specifica

| Etichetta | Significato |
| --- | --- |
| **Obbligatorio** | Vincolo da rispettare durante gli interventi autorizzati. |
| **Raccomandazione** | Soluzione preferita; una scelta diversa richiede motivazione nel relativo intervento. |
| **Direzione approvata** | Comportamento ammesso e incluso nella visione futura, da progettare per il caso concreto. Non equivale a funzionalità già disponibile o autorizzazione a implementarla. |
| **Implementato** | Comportamento rilevato nel codice locale alla formalizzazione. Non implica pubblicazione o verifica su ogni dispositivo. |
| **Da approvare** | Scelta puntuale o specifica ancora aperta, da presentare prima dell'implementazione interessata. |

**Obbligatorio:** mantenere distinte queste categorie anche nei resoconti e nelle modifiche future. Un comportamento pianificato non deve essere presentato come esistente.

## 2. Visione del prodotto

TURNI deve essere moderna, professionale, fluida, dinamica, intuitiva, riconoscibile e piacevole da usare. La rapidità nelle operazioni ripetitive e una qualità d'interazione vicina alle moderne app mobili native sono obiettivi simultanei.

**Obbligatorio:** mantenere l'architettura HTML, CSS e JavaScript vanilla e l'evoluzione incrementale. Separare presentazione e regole applicative, riutilizzare prima di duplicare, evitare riscritture generali. Nessuna nuova dipendenza senza motivazione concreta e approvazione nel relativo incarico.

Riferimenti progettuali:

- [Google Material Design 3](https://m3.material.io/).
- [Material Motion e Material 3 Expressive](https://m3.material.io/styles/motion), dove appropriato.
- [UX in Motion Manifesto di Issara Willenskomer](https://medium.com/ux-in-motion/creating-usability-with-motion-the-ux-in-motion-manifesto-a87a4584ddc).
- Mobile-first, continuità spaziale, manipolazione diretta e progressive enhancement.

**Obbligatorio:** adottare fedelmente pattern, coreografie e parametri ufficiali Material, adattandoli alla piattaforma Web soltanto dove necessario e documentato. Non definire un sistema motion alternativo né scegliere empiricamente numeri già disponibili. UX in Motion resta complementare. Non mescolare implementazioni/generazioni differenti; in assenza di riferimenti ufficiali adeguati, una proposta personalizzata richiede motivazione e approvazione. La scelta del componente pertinente preserva i requisiti funzionali e accessibili di TURNI.

## 3. Base implementata e confini

La base locale comprende:

- token e temi in `styles/base.css`; regole specifiche in `styles/calendar.css`, `styles/panels.css` e `styles/dialog.css`;
- navigazione adattiva e selezione delle sezioni in `src/app.js` e `index.html`;
- calendario mese/settimana/elenco e dettaglio in `src/components/calendar.js`;
- inserimento in `src/components/manual.js`; modifica e tipologie in `src/components/edit-config.js`;
- dialoghi centralizzati in `src/components/dialog.js`;
- esportazione ICS, backup e ripristino nei componenti dedicati;
- coordinamento delle operazioni in `src/services/operation-coordinator.js`.

**Fase 9.9.4 approvata dall'utente dopo verifiche manuali positive.** La barra mantiene 200 ms Standard. Il precedente ingresso dialoghi 160 ms/8 px/0,98 è sostituito nell'incarico Dialoghi e menu dai profili W-D/W-M. Contratto corrente e verifiche al §8.11 della specifica motion.

Esiste una fondazione CSS centralizzata del Motion System. La transizione 9.9.5 non approvata è stata corretta nella **9.9.5a, ora chiusa**: l'utente ha approvato la resa visiva e la validazione tecnica conclusiva ha superato 447 test. Fonte, parametri, stacking, adattamenti e limiti delle prove sono in [motion-specification.md, §8](motion-specification.md#8-correzione-della-fase-995). Draggable Bottom Sheet, Semantic Zoom, Container Transform e reflow animato non sono funzionalità implementate. Non è presente un FAB. I pannelli inferiori esistono come superfici dialogo, senza un sistema di trascinamento. Le verifiche manuali residue della Fase 9.9.3 restano aperte.

Il layout dell'editor mobile della Fase 9.8.2c è approvato dopo verifica dell'utente su smartphone. **Obbligatorio:** preservarne data visibile, comandi raggiungibili, contenuto centrale scorrevole e protezione della bozza.

**Fase 9.9.6** approvata visivamente, con controlli reali residui e chiusura complessiva sospesa (§8.5). Transizioni fra viste, capsula, tipografia (§8.6), Shared Axis X temporale (§8.7), fasi A–C (§8.8) e revisione visiva v39 (§8.9) hanno approvazione visiva dell'utente. La v39 è chiusa dopo esito positivo dei due test CSS predisposti. Accessibilità, prestazioni e prove reali specifiche non confermate restano aperte. L'uso normale dopo l'intervento PWA ha esito positivo. Il gesto nella sola griglia Mese (§8.10) ha approvazione manuale v40 per direzione, sensibilità e passaggio al mese precedente/successivo. Restano aperte le prove specifiche non confermate. Cache corrente v47, 35 risorse.

**Confine di persistenza implementato, passo 1 del piano cloud.** Avvio, catalogo, salvataggi, riallineamento, backup, ripristino e letture ICS usano `src/services/persistence.js`, selezionato una volta e collegato all'adattatore locale. L'adattatore delega alle transazioni esistenti di `storage.js`. Il database conserva nome, versione 2, chiavi e dati. La lettura del catalogo per anteprima mantiene il contratto senza creazione/upgrade. I controller degli editor conservano callback, rollback e gestione dei conflitti. API legacy e helper puri rimangono disponibili. Le preferenze di tema e calendario attivo conservano il proprio LocalStorage. Contratto, eccezioni e verifiche nel [piano cloud, §12](cloud-plan.md#12-passo-1-implementato--confine-di-persistenza-locale). Questo intervento distribuisce due moduli aggiuntivi nella cache v47 e conserva il ciclo di aggiornamento esistente.

**Esito manuale v47.** L'utente riferisce uso normale senza problemi. Le prove specifiche non confermate conservano il proprio stato, comprese concorrenza, rollback, accessibilità, offline e PWA installata. Il successivo passo 2 prepara soltanto schema SQL e autorizzazioni, con verifiche locali e limiti registrati nel piano cloud §13.

## 4. Visual System

### 4.1 Palette semantica e temi

**Obbligatorio:** riutilizzare la palette attuale; non ridefinire arbitrariamente l'identità cromatica. Scegliere i colori in base al ruolo, non al singolo schermo. Mantenere gli stessi significati nei temi chiaro e scuro.

Valori implementati alla formalizzazione:

| Token | Ruolo | Chiaro | Scuro |
| --- | --- | --- | --- |
| `--bg` | Sfondo | `#f6f1fa` | `#15111b` |
| `--surface` | Superficie principale | `#fffbff` | `#201a26` |
| `--ink` | Testo principale | `#211b29` | `#f0e7f3` |
| `--muted` | Testo secondario | `#534a5e` | `#cfc0d6` |
| `--line` | Separazione | `#ddd4e5` | `#4a3e53` |
| `--outline` | Contorni | `#776b82` | `#a597af` |
| `--accent` | Accento | `#634589` | `#d9bafa` |
| `--on-accent` | Contenuto sull'accento | `#ffffff` | `#341a4d` |
| `--accent-container` | Contenitore accentato | `#eddefd` | `#4b3264` |
| `--on-accent-container` | Contenuto sul contenitore | `#291541` | `#f3e4ff` |
| `--focus` | Indicatore di focus | `#604184` | `#e2c6ff` |
| `--danger` / `--on-danger` | Errore e relativo contenuto | `#a52939` / `#ffffff` | `#ffb3bb` / `#580c1b` |
| `--danger-soft` | Superficie errore | `#ffe2e6` | `#542631` |
| `--success` / `--success-soft` | Successo e superficie | `#22623f` / `#e1f4e7` | `#a2dcba` / `#203d2f` |
| `--warning` / `--warning-soft` | Avviso e superficie | `#745000` / `#ffedc5` | `#ffd88c` / `#45351c` |
| `--soft` / `--soft-alt` | Superfici secondarie | `#ebe3f1` / `#f4edf8` | `#312739` / `#292131` |
| `--disabled-surface` / `--disabled-ink` | Controlli disabilitati | `#ece6ef` / `#655b6c` | `#3a3141` / `#b7a9bf` |

**Implementato:** scelta sistema/chiaro/scuro, attributo `data-theme` e `color-scheme`. Nella Fase 9.9.3 i metadati della pagina seguono lo sfondo chiaro/scuro; il manifest usa lo sfondo chiaro come valore iniziale statico. La resa all'avvio della PWA installata richiede verifica su dispositivo. **Raccomandazione:** mantenere una sola derivazione della preferenza del tema.

### 4.2 Colori delle tipologie

**Obbligatorio:** trattare i colori delle tipologie come dati dell'utente, distinti dai colori semantici dell'interfaccia. Non sostituirli con i colori del tema e non attribuire loro automaticamente significati di errore o successo. Conservare il calcolo del testo contrastante e accompagnare il colore con codice, descrizione o altro identificatore testuale.

**Raccomandazione:** mostrare un indicatore comprensibile anche quando una tipologia non è disponibile; uniformare il ripiego fra le viste senza modificare i dati.

### 4.3 Tipografia, gerarchia e iconografia

**Implementato:** famiglia `system-ui, sans-serif`, interlinea generale 1,5, dimensioni contestuali definite nei fogli CSS. L'incarico successivo alla 9.9.6 introduce una scala parziale consumata da calendario e selettori Tema/Vista; non è una migrazione tipografica generale.

| Ruolo/token implementato | Valore | Uso |
| --- | --- | --- |
| `--type-label-small-size` | `.6875rem` (11 px a radice 16 px) | Badge compatti e conteggio aggiuntivo del mese |
| `--type-label-medium-size` | `.75rem` (12 px) | Intestazioni dei giorni e badge in Settimana/Elenco |
| `--type-label-large-size` | `.875rem` (14 px) | Legende, opzioni Tema/Vista e date complete |
| `--type-body-medium-size` | `.875rem` (14 px) | Corpo delle righe Settimana/Elenco e stato vuoto |
| `--type-line-small` / `--type-line-medium` | `1rem` / `1.25rem` | Interlinee 16/20 px dei ruoli estesi e dei controlli |
| `--type-calendar-day-size` | `.8125rem` (13 px) | Numero compatto del giorno mensile, variante locale intenzionale |

Riferimento dimensionale: token M3 W `v0_192`, `_md-sys-typescale.scss`, allo stesso commit del registro motion. Ruoli, font di sistema e pesi locali costituiscono l'adattamento del prodotto, non un'importazione completa della tipografia Roboto Material. Il periodo conserva il `clamp()` 18–20 px comune alle tre viste; il dettaglio condiviso non cambia. Le precedenti differenze di dimensione della legenda su Mese mobile sono eliminate; 11/13 px nella griglia e 12/14 px nelle righe restano differenze motivate dalla densità.

**Selettori Tema/Vista.** Radio nativi, `checked`, legende e tastiera conservano il proprio contratto. La selezione è rappresentata dal riempimento della capsula e dal peso 700 immediato. Il ripiego senza capsula mantiene il riempimento statico. I contorni decorativi e i separatori visibili sono rimossi, con bordi trasparenti dove necessari a conservare la geometria. Hover 8%, pressione/focus 12% usano livelli statici. Il focus visibile ha un anello di 3 px distinto dalla selezione. In contrasto forzato, capsula decorativa esclusa, contorno selezionato `CanvasText` e focus esterno tratteggiato `Highlight`. Questi ultimi restano distinguibili anche con il riempimento di interazione `Highlight`. Fonti e revisione visuale al §8.9 della specifica motion.

**Pulsante azioni calendario.** Adattamento visivo dello Standard Icon Button Material, superficie trasparente, testo/icona `--muted`, raggio pill e area preesistente 48 px. Hover 8% e pressione/focus 12% sono statici. Il focus ordinario mantiene l'anello globale da 3 px. In contrasto forzato usa contorno e colori di sistema ButtonText/ButtonFace e focus tratteggiato Highlight. Il glyph e la semantica del menu conservano il proprio contratto.

**Direzione approvata:** ruoli espliciti per titolo applicazione, titolo sezione/dialogo, titolo del contenuto corrente, corpo, etichetta di controllo e annotazione. **Obbligatorio:** conservare la gerarchia semantica dei titoli, consentire ingrandimento e ritorno a capo, evitare che informazioni essenziali dipendano da testo minuscolo o troncato.

**Raccomandazione:** consolidare prima i valori già impiegati; approvare in fase di componenti i valori definitivi della scala. Non introdurre font esterni per ottenere uniformità.

Le icone devono avere ingombro, peso e allineamento coerenti. I controlli a sola icona devono avere un nome accessibile; le icone decorative devono essere escluse dal nome. Riutilizzare SVG e risorse esistenti; l'adozione di una nuova famiglia completa è **da approvare**. Testo, spazio e peso devono esprimere la gerarchia anche senza colore o animazione.

### 4.4 Spaziature, dimensioni e forme

| Famiglia implementata | Valori | Regola |
| --- | --- | --- |
| `--space-1` … `--space-6` | 4, 8, 12, 16, 20, 24 px | Riutilizzare la scala; motivare nuove misure con esigenze del componente |
| `--control-size` | 48 px | Riferimento per i controlli ordinari e le aree touch |
| Raggi small/medium/large/dialog/pill | 8, 12, 20, 28, 999 px | Scegliere per ruolo e mantenere coerenza fra varianti |
| `--page-gutter` | 12 px, più ampio nei layout previsti | Coordinare con safe area e larghezza disponibile |

**Obbligatorio:** non ridurre indiscriminatamente i controlli per adattarli al telefono. Valutare l'intera area attivabile, non solo il disegno. Eccezioni dense, come la griglia mensile, richiedono verifica ergonomica e alternative accessibili: il riferimento di 48 px non descrive ogni cella già esistente.

### 4.5 Superfici ed elevazione

**Implementato:** superfici, contorni, scrim e un'ombra comune: `0 4px 16px rgba(39, 21, 58, .08)` nel chiaro, equivalente nera con opacità `.28` nello scuro. Scrim chiaro `rgba(25, 16, 33, .6)`, scuro `rgba(0, 0, 0, .68)`.

**Direzione approvata:** distinguere superficie del contenuto, superficie contestuale e superficie modale. **Raccomandazione:** pochi livelli di elevazione semantici; usare insieme superficie, contorno e ombra, verificandoli nel tema scuro. I valori dei livelli aggiuntivi sono **da approvare**. Non assegnare un'ombra diversa a ogni scheda senza una differenza di ruolo.

### 4.6 Responsive e safe area

Soglie implementate con scopi diversi:

| Soglia | Uso attuale |
| --- | --- |
| 481 px | Disposizione delle azioni nei dialoghi |
| 521 px | Spaziature e disposizioni di schede/controlli |
| 600 px | Passaggio fra configurazione telefono e layout più ampio; editor mobile e superfici calendario |
| 840 px | Configurazione desktop della navigazione |

**Obbligatorio:** mobile-first, nessuno scorrimento orizzontale involontario, contenuti utilizzabili con testo ingrandito e tastiera virtuale. Applicare le variabili safe area già presenti, evitando compensazioni duplicate. Conservare gli adattamenti VisualViewport e il comportamento per altezza ridotta dell'editor finché una modifica esplicitamente verificata non li sostituisce.

**Raccomandazione:** documentare lo scopo di ogni nuova soglia e verificare i confini. Le media query non devono essere progettate assumendo l'uso diretto di normali custom properties nelle condizioni.

### 4.7 Stati condivisi

Ogni componente deve distinguere gli stati pertinenti: normale, hover quando disponibile, premuto, focus visibile, selezionato/attivo, disabilitato, occupato, errore e successo.

**Obbligatorio:** sincronizzare stato applicativo, rappresentazione visiva e semantica. Usare HTML nativo e ARIA appropriata: `aria-pressed` per pulsanti di selezione, `aria-current` per destinazione corrente, `aria-expanded` per controlli di espansione. Non applicare tutti gli attributi a ogni controllo. La transizione non deve ritardare il nuovo stato programmatico.

## 5. Component System: contratti

Le descrizioni seguenti sono contratti per lo sviluppo incrementale. Le funzionalità future sono segnalate; l'elenco non dichiara che tutte le varianti siano già implementate. Gli stati della sezione 4.7 si applicano dove pertinenti.

| Componente | Aspetto e gerarchia | Stati e comportamento | Accessibilità e responsive | Feedback e compatibilità motion |
| --- | --- | --- | --- | --- |
| Pulsanti | Geometria condivisa; primario, secondario, outline e distruttivo distinti | Azione univoca; distinguere occupato da disabilitato; prevenire invii duplicati | Elemento nativo, nome esplicito, focus visibile e area touch adeguata; etichetta adattabile | Pressione immediata; transizione breve di stato, nessuna attesa prima dell'azione |
| Campi | Etichetta persistente, valore leggibile, aiuto ed errore vicini | Normale, focus, invalido, disabilitato; preservare il valore durante aggiornamenti visivi | Label associata, descrizioni collegate, tipo/inputmode appropriati; layout utilizzabile con tastiera | Errore immediato e comprensibile; evitare scuotimenti e spostamenti ripetuti |
| Selettori | Pulsanti, radio o select in base a scelta e spazio | Una fonte della selezione; stato visivo e semantico sincronizzati | Preferire controlli nativi; tastiera coerente con il controllo scelto; gruppi denominati | State Transition; non ricreare inutilmente il controllo focalizzato |
| Schede | Ruolo della superficie esplicito, titoli e spazi condivisi | Contenitore statico salvo azione identificata; distinguere selezione e clic | Non rendere cliccabile implicitamente tutta una scheda con azioni annidate; flusso mobile leggibile | Reflow solo se aiuta a seguire elementi identificabili |
| Menu | Superficie contestuale ancorata alla provenienza | Aperto/chiuso, comando disponibile/occupato; chiusura prevedibile | Semantica coerente con i comandi effettivi; tastiera, Escape e ritorno focus; variante mobile appropriata | Scale & Fade o relazione spaziale breve; nessuna selezione durante uno stato fantasma |
| Dialoghi | Titolo, contenuto e azioni gerarchizzati | Riusare il servizio esistente, coda e risultati; chiusura/cancellazione senza ambiguità | Dialogo nativo, focus iniziale sensato, contenimento modale e ripristino; contenuto scorrevole su telefono | Entrata/uscita coordinate senza alterare la semantica o risolvere due volte le richieste |
| Bottom Sheet | Superficie inferiore con contenuto e azioni leggibili | Esiste la superficie; trascinamento e livelli sono futuri, da specificare | Chiusura esplicita, Escape quando appropriato, focus modale; safe area e tastiera | Draggable Bottom Sheet approvato come direzione; movimento diretto e assestamento interrompibile |
| Navigazione | Stesse destinazioni e stato fra barra mobile, rail e desktop | Destinazione corrente distinta da hover/focus; cambio soggetto alle protezioni della bozza | Landmark e nomi espliciti, ordine stabile; etichette accessibili anche nella forma compatta | Fade Through fra sezioni indipendenti; indicatore coordinato senza animare inutilmente l'intera struttura |
| Intestazioni | Identità, sezione e contesto distinguibili | Data e comandi correnti aggiornati coerentemente | Titoli semantici; spazio per nomi lunghi; editor mobile stabile | Azioni contestuali coordinate; eventuale contrazione fuori dall'editor richiede specifica |
| Calendario | Mese, settimana ed elenco condividono linguaggio di selezione e turni | Data corrente, selezionata e giorni con turni distinti; preservare l'ancora temporale | Conservare tastiera e semantica esistenti; rendere disponibili turni e ripieghi testuali; adattamento a spazio e densità | Shared Axis per tempo; Container Transform e Semantic Zoom come evoluzioni progettate |
| Editor | Intestazione, contenuto centrale e azioni stabili | Selezione, bozza, errore, salvataggio e uscita distinti; conservare guardie e focus aggiornato | Data e navigazione raggiungibili; nessun salto del focus estraneo; riepiloghi consultabili e annunci mirati | Transizione del contenuto pertinente; non spostare i comandi sotto il dito |
| Indicatori | Stato e avanzamento leggibili anche testualmente | Determinato solo con misura reale; attività indeterminata senza percentuali inventate | Nome/valore o annuncio pertinente; evitare annunci continui inutili; leggibilità su schermi piccoli | Value Change misurato; movimento ridotto conserva informazione e stato |
| Messaggi e notifiche | Successo, avviso ed errore distinti con testo oltre al colore | Persistenza adeguata; errori recuperabili e azione successiva chiara | Annuncio proporzionato; errore importante non scompare prima della lettura; layout senza coprire comandi | Feedback non bloccante quando appropriato; la futura alternativa ai successi modali va approvata |
| FAB futuro | Azione primaria davvero dominante e riconoscibile | Non implementato; evitare duplicazione/confusione con le azioni contestuali | Nome, focus, posizione e safe area; non coprire griglia, nav o tastiera | Contextual Action Transition possibile; introduzione e destinazione sono da approvare |

**Obbligatorio:** prima di aggiungere una variante, verificare se un componente esistente soddisfa il contratto. Le differenze legate al contesto devono essere intenzionali e documentate.

## 6. Motion System: regole generali

**Precedenza normativa:** le sezioni seguenti descrivono infrastruttura e stato locale delle Fasi 9.9.4–9.9.5. Le tabelle dei valori esistenti non costituiscono una specifica Material né un catalogo di numeri da riusare indiscriminatamente. Dalla 9.9.4a ricette e parametri di destinazione sono definiti in [motion-specification.md](motion-specification.md), con fonte e generazione. L'approvazione funzionale della 9.9.4 non equivale alla conformità normativa degli effetti esistenti.

### 6.1 Architettura e responsabilità

**Modifica cloud, scelta proposta/campi v76 (da verificare).** La v75 ha superato 406 test mirati e 1173 complessivi secondo l'utente. Per una proposta prepared divergente, la card distingue valori custoditi e modifiche successive: ripristino dei campi o nuova preparazione dai campi richiedono confronto e conferma espliciti. Annulla/Esc conserva entrambe le versioni; nessun invio automatico. Solo un tentativo mai inviato può essere sostituito con un nuovo ID; nell'incertezza resta esclusivamente il replay originale. Focus condizionato e un'unica live region, dialogo W-D esistente senza nuovi parametri. **Salva cloud resta disabilitato.** Cache v76/57 risorse, nuovi test scritti ma non eseguiti; [piano cloud §46](cloud-plan.md#46-modifica-scelta-fra-proposta-preparata-e-campi-divergenti-v76-da-verificare).

**Audit verticale Modifica cloud v75: comando non abilitato.** La v74 ha superato 400 test mirati e 1167 complessivi secondo l'utente. L'audit ha individuato due problemi: scarto implicito di bozze cloud note al cambio Auth e primo invio di un payload preparato diverso dai campi visibili. Ora le bozze preparate/rifiutate hanno conferma esplicita di uscita; l'invio con campi divergenti è bloccato senza nuovi ID. Il replay incerto conserva invece payload originale e nuovi campi distinti. **Salva cloud resta disabled**: manca una scelta UI accessibile per ripristinare o rivedere la proposta preparata divergente, prima di aprire il solo flusso di modifica owner/editor. Nessun ampliamento di canWrite o degli altri editor; dialogo W-D/supporting text esistenti, nessun nuovo motion. Cache v75/57 risorse, nuovi test non eseguiti; [piano cloud §45](cloud-plan.md#45-audit-verticale-di-modifica-cloud-e-guardie-v75--abilitazione-bloccata).

**Modifica cloud, riallineamento del conflitto certo v74 (da verificare).** L'utente riferisce 215 test mirati e 1153 complessivi superati per Verifica esito/v73. La card offre ora «Riallinea proposta» solo dopo conflitto certo: lettura separata, confronto originale/remoto/proposto e conferma o annullamento nel dialogo W-D esistente. Confermare installa la base letta e prepara un nuovo ID contro la nuova revisione, senza inviare modifiche. Campi/proposta restano separati; turno eliminato/spostato/ambiguo/modalità cambiata non viene ricreato. Nell'incertezza resta solo il replay originale. Nessun nuovo motion; focus condizionato e live region esistenti riusati. **Salva cloud ancora disabilitato.** Cache v74/57 risorse, nuovi test non eseguiti; contratto e limiti nel [piano cloud §44](cloud-plan.md#44-modifica-riallineamento-guidato-del-conflitto-certo-v74-da-verificare).

**Correzione tecnica v73, da verificare.** Il controller registra gli eventi di chiusura/ripresa solo se l'host offre un metodo addEventListener chiamabile; gli host controllati privi di EventTarget non interrompono più l'inizializzazione per questo motivo. Stato/replay espliciti e Salva cloud disabilitato invariati. Cache v73/57 risorse, regressione scritta ma non eseguita; dettagli al piano cloud §43.1. Nessuna modifica visiva o motion.

**Modifica cloud, recupero dell'incertezza v72 (da verificare).** L'integrazione v71 ha superato 208 test mirati e 1145 complessivi secondo l'utente. Una card esterna alle regioni motion comunica l'esito con una sola live region e offre «Verifica esito», esclusivamente replay dell'handle originale. Deduplica, proposta, dati/revisione confermati una sola volta e focus condizionato all'interazione corrente; nessuna animazione nuova. Indietro conserva il tentativo; cambio turno non lo migra. Uscita/cambio contesto/logout richiedono un avviso sul possibile commit e sulla perdita dell'handle; ricarica esplicita, nuovo accesso e lettura del calendario prima di ulteriori modifiche. beforeunload è solo un avviso browser non garantito; nessun recupero persistente dopo reload. **Salva cloud resta disabilitato**, e il riallineamento dei conflitti non è ancora implementato. Cache v72/57 risorse, nuovi test non eseguiti. Contratto completo nel [piano cloud §43](cloud-plan.md#43-modifica-verifica-esplicita-dellesito-incerto-e-uscite-v72).

**Modifica cloud, controller integrato v71; comando UI disabilitato.** Il custode del §41 ha superato 176 test mirati e 1136 complessivi secondo l'utente. È ora composto dal solo controller Modifica e riceve il boundary dal bootstrap; conserva proposta/handle e impedisce reset generici o cambio turno irrisolti. La sua API tecnica non è collegata ai pulsanti. Salva resta disabled nel cloud per tutti i ruoli: mancano ancora azione accessibile di verifica dell'esito, riallineamento guidato senza scarto e uscita incerta consapevole. Nessun nuovo messaggio/motion o spostamento focus su conferma tecnica; percorso locale conservato. Cache v71, 57 risorse; test nuovi non eseguiti. Contratto e limiti nel [piano cloud §42](cloud-plan.md#42-modifica-integrazione-del-custode-nel-controller-salva-cloud-disabilitato-v71). I paragrafi di isolamento dei §40–41 sotto descrivono lo stato precedente.

**Modifica cloud, supporto preliminare isolato.** Dopo 120 test mirati e 1124 complessivi del bootstrap riferiti dall'utente, il controller Modifica risulta ancora privo della custodia di un tentativo incerto. È stato quindi implementato solo il custode DOM-free `cloud-edit-proposal.js`, non importato dall'app: proposta separata, replay dello stesso handle, pubblicazione singola dopo conferma corrente. Nessun comando cloud abilitato, nessun focus/motion o editor modificato; cache v70 invariata. Prima del collegamento serviranno una presentazione accessibile dell'incertezza, riallineamento senza scarto della proposta e conferma di uscita che non prometta rollback remoto. Contratto e limiti nel [piano cloud §41](cloud-plan.md#41-modifica-cloud-custodia-preliminare-della-proposta-comando-non-abilitato). Test scritti, non eseguiti.

**Confine di salvataggio cloud, v70 (bootstrap implementato, nuove verifiche pendenti).** Il router espone `cloudSave`, distinto dalle API legacy. Il bootstrap inietta ora la capacità del provider ordinario, che compone il writer con le letture nella stessa sessione verificata. UI, `canWrite` e comandi cloud legacy restano in sola lettura: nessun controller o bottone viene abilitato. Nessuna nuova presentazione o animazione. Un futuro controller potrà avanzare revisione/pubblicare la proposta solo dopo ricevuta `confirmed` e controllo immediato `cloudSave.isCurrent(result)`; conflitto e incertezza conservano proposta e revisione, con replay esplicito dello stesso tentativo nello stesso contesto. Logout, altro account/provider, calendario o generazione rendono obsolete le risposte. Il router v69 ha superato 89 test mirati e 1110 complessivi secondo il resoconto dell'utente; il collegamento v70 resta da verificare. Contratto e limiti nel [piano cloud §40](cloud-plan.md#40-bootstrap-del-writer-verificato-v70-da-verificare). Non collegare i controller locali a questo percorso prima del relativo incarico.

**Implementato dalla Fase 9.9.4.** `styles/motion.css` centralizza token e ricette utilizzate. `src/services/motion.js` contiene Shared Axis X, Fade Through e capsule Tema/Vista, approvati visivamente. La navigazione temporale usa un'istanza indipendente della Shared Axis X con coordinamento locale in `calendar.js`. Il successivo `src/services/sheet-motion.js` porta il profilo AndroidX Standard delle sheet mobili del giorno e delle azioni calendario e coordina i backdrop delle modali individuate. `src/services/calendar-swipe.js` aggiunge il comando tramite gesto soltanto alla griglia Mese, usando lo stesso percorso delle frecce. Cache corrente **v46**, 33 risorse, comprendenti i servizi e lo script autonomo `src/services/app-update.js`. Stato applicativo e chiusure tecniche restano sincroni. Sheet e blur hanno approvazione visiva dell'utente, comprese tinta/intensità nei due temi. Restano aperte accessibilità, prestazioni e prove reali specifiche non confermate.

**Evoluzione della fondazione.** La barra conserva CSS Transitions. Shared Axis X e Fade Through usano WAAPI dalle Fasi 9.9.5a–9.9.6. Nell'incarico Dialoghi e menu il nuovo servizio `surface-motion.js` sostituisce l'ingresso CSS dei dialoghi e coordina le tracce W-D/W-M. Le azioni calendario mobile riusano il solver AndroidX già fissato. Cache corrente v46 con 33 risorse.

**Direzione approvata.** Estendere il movimento per casi concreti autorizzati, con proprietà degli effetti per regione, annullamento, pulizia, protezione delle callback e preferenza ridotta aggiornata durante l'uso. Il porting spring del §8.8 comprende soltanto i regimi e i binding della sheet scelta. La scelta globale Standard/Expressive resta aperta.

**Obbligatorio:** il coordinatore delle operazioni resta responsabile delle operazioni applicative; il servizio dialoghi resta responsabile della modalità e dei risultati. Il movimento presenta lo stato accettato, senza duplicare queste responsabilità o cambiare persistenza e regole dei turni.

**Contratto delle superfici A–C.** La sheet del giorno mobile entra dal basso ed esce verso il basso, con profilo AndroidX Standard versionato al §8.8 della specifica motion. Le chiusure tecniche e il passaggio all'editor sono immediati. I backdrop delle due sheet mobili e dei dialoghi `.app-dialog`, inclusa l'esportazione ICS, usano il blur 2 px approvato visivamente dall'utente. Scrim e superfici opache conservano i colori esistenti. Fallback senza filtro, contrasto forzato e trasparenza ridotta sono previsti nel codice. La verifica reale di accessibilità rimane aperta. Le modali sovrapposte condividono un solo backdrop visibile. I menu desktop e il dettaglio inline conservano il loro contratto.

**Tinta leggera del rinnovo A–C.** Il token `--modal-blur-scrim` riprende gli RGB dello scrim del tema con alpha 0.24 nel chiaro e 0.32 nello scuro. Tinta e intensità nei due temi hanno approvazione visiva esplicita dell'utente. Si applicano nel blocco `@supports` del blur. Il ripiego senza filtro mantiene `--scrim` con alpha 0.6/0.68. Trasparenza ridotta e contrasto forzato usano lo sfondo opaco già previsto. Il raggio resta fisso a 2 px. Il nuovo profilo W-D normalizza l'inviluppo dello scrim su questa tinta approvata (§8.11).

**Risultati A–C.** 552 test automatici superati, inclusi 31 nuovi casi, 49 controlli sintattici e controllo del diff positivi. Cache v36 con 30 risorse. Le prove numeriche e DOM controllate sono distinte dalle verifiche visive, di accessibilità, browser/PWA e prestazioni su smartphone, elencate al §8.8 e ancora aperte.

**Risultati del rinnovo A–C.** Riutilizzati sheet, solver e coordinamento esistenti. Riconfermati i binding al pin AndroidX e il confronto numerico. Aggiunti 3 casi per tinta/ripiego e passaggio immediato ad Aggiungi/Modifica durante l'uscita. Superati 49 casi mirati complessivi, la suite completa con **570 test** e i **51 controlli sintattici**. Diff positivo con gestione CRLF. Cache **v38**, stesse 31 risorse. I test CSS sono statici e quelli di focus/ciclo usano DOM controllato. Restano aperte resa e prestazioni reali di sheet/blur, screen reader e PWA, oltre agli aggiornamenti con bozze aperte e più istanze. Procedura e limiti al §8.8 della specifica motion.

**Approvazioni visive successive.** L'utente approva movimento della sheet e blur attuale, comprese tinta e intensità nei temi chiaro e scuro. Approva successivamente la revisione dei controlli senza bordi v39. Su nuova autorizzazione esplicita sono eseguiti i due test CSS predisposti, entrambi superati, e il controllo del diff, positivo. L'intervento v39 è chiuso. I due casi sono inclusi anche nella successiva suite completa del gesto Mese. Restano aperte accessibilità, contrasto forzato e prestazioni non effettivamente provate e le altre prove specifiche non confermate.

### 6.2 Parametri e scelta del movimento

**Passaggi interni di Modifica, intervento 1.** Implementata Shared Axis X tra Preparazione ed Editor nelle due direzioni, con il profilo Flutter già approvato. L'utente approva manualmente la v42, giudicando il passaggio fluido e funzionante. Restano aperte focus nativo approfondito, tastiera, rotazione, screen reader e PWA installata. Il servizio mantiene l'API della navigazione tra giornate. Focus, proposta e cambio applicativo conservano il contratto del §8.12 della specifica motion.

**Passaggi interni di Inserimento, intervento 2.** Implementata Shared Axis X Preparazione ↔ Giornata, approvata visivamente dall'utente nella v43. Restano aperte le prove specifiche non confermate, comprese tastiera aperta, rotazione, screen reader e PWA installata. Frame mobile, scroll, bozza, ripresa, scarto, data e focus conservano il contratto del §8.13. Cambiamenti di geometria durante l'effetto portano alla presentazione finale statica.

**Completamento degli editor, intervento 3.** Inserimento e Modifica presentano il riepilogo con Shared Axis X avanti dopo salvataggio riuscito. Le card di completamento sono incluse nel corpo delle fasi esistente. Risultato, data selezionata e focus sul ritorno vengono aggiornati dal flusso applicativo e restano indipendenti dalla durata. Su errore, annullamento o conflitto l'editor conserva lo stato utile a riprovare. Guardie, dialoghi e persistenza seguono il comportamento precedente. L'utente approva visivamente la v44, confermando che le transizioni funzionano bene. Restano aperte le prove specifiche non confermate, comprese focus nativo, tastiera, rotazione, screen reader, PWA installata e prestazioni misurate. Cache v44 con 33 risorse. Dettagli al §8.14 della specifica motion.

**Dettagli del turno in Modifica.** Fade Through locale di orari e tipologie dopo il cambio accettato fra turni diversi della stessa giornata. Data, descrizione del turno attuale, selettore e comandi restano esterni. Stato selezionato e campi si aggiornano subito. Conferma annullata, contesto obsoleto e riselezione dello stesso turno conservano il percorso statico. Focus interno, scroll e geometria incoerenti applicano il risultato finale. Il movimento dei dettagli viene annullato prima delle catture Shared Axis. Profilo e verifiche al §8.15 della specifica motion. Esito visivo positivo della v45 su smartphone comunicato per apertura e transizione dei dettagli. Restano aperte le prove specifiche non confermate, comprese focus nativo approfondito, tastiera, rotazione, screen reader, PWA installata e prestazioni misurate. Cache v45 con 33 risorse.

**Ripristino, transizioni e robustezza.** La comparsa dell'anteprima e il suo annullamento usano il profilo Flutter Material Fade. Il passaggio anteprima → risultato usa Shared Axis X dopo commit e aggiornamento catalogo. Il risultato è immediatamente statico se la cornice o lo scroll differiscono dalla cattura. Focus, annunci e comandi restano indipendenti dalla durata. Selettore nativo, importazione additiva e rinomine mantengono il proprio contratto. Corretti lo stato di lettura rimasto dopo uno scarto per coordinatore occupato, il blocco al rientro durante una vecchia lettura e il risultato/focus obsoleto dopo invalidazione del contesto durante importazione o refresh. Prove funzionali e motion sono separate al §8.16 della specifica. Prova visiva aperta, cache v46 con 33 risorse.

| Aspetto | Regola |
| --- | --- |
| Durate | Usare durata e singole fasi dell'implementazione ufficiale scelta. I 160/200 ms esistenti sono inventario locale, non base normativa per le migrazioni |
| Easing | Recuperare curve e associazioni alla proprietà dalla ricetta ufficiale; non scambiare Legacy, Standard ed Emphasized né inventare assestamenti |
| Ampiezza | Usare distanza/scala della fonte ufficiale e dichiarare la conversione delle unità Web; gli 8/16 px e 0,98 locali restano da riallineare dove divergenti |
| Direzione | Rappresentare relazione reale: tempo lungo asse coerente, superficie dalla propria origine, profondità per cambio di livello; documentare il rapporto con precedente/successivo |
| Entrata e uscita | Progettarle insieme, includendo chiusura rapida e riapertura. Le superfici non devono restare invisibilmente interattive o catturare focus dopo la chiusura |
| Trasformazioni | Privilegiare `transform` e `opacity`; evitare distorsioni del testo, perdita dell'ancora o duplicati accessibili. Container Transform richiede identità chiara fra origine e destinazione |
| Dissolvenze | Usarle per cambi di contesto o superficie; non dissolvere continuamente testo, campi o focus durante digitazione e selezioni ripetute |
| Costi | Misurare sui telefoni obiettivo; evitare layout forzati ripetuti, grandi superfici filtrate e `will-change` permanente. Non assumere fluidità in base alla sola API |

### 6.2.1 Token effettivi e durate

I seguenti token descrivono gli effetti attuali. Navigazione temporale, Fade Through e capsule conservano i parametri approvati. Dialoghi e menu usano le tracce W-D/W-M definite nel servizio `surface-motion.js`. L'utente ha approvato visivamente la v41 nel browser e su smartphone, confermando apertura e chiusura di dialoghi, menu e azioni calendario fluide e funzionanti. Restano aperte le prove specifiche non confermate, comprese screen reader, focus nativo approfondito, prestazioni misurate e PWA installata (§8.11).

| Token | Valore | Uso effettivo |
| --- | --- | --- |
| `--motion-duration-medium` | `200ms` | Variazione dell'avanzamento |
| `--motion-duration-shared-axis` | `300ms` | Shared Axis X dell'editor e dei periodi del calendario, default F |
| `--motion-duration-fade-through` | `300ms` | Fade Through fra destinazioni principali e fra viste del calendario |
| `--motion-duration-selection-indicator` | `250ms` | Movimento delle capsule Tema/Vista, da W Tabs |
| `--motion-easing-emphasized-web` | `cubic-bezier(0.3, 0, 0, 1)` | Approssimazione Emphasized dichiarata da W, capsule; stesso valore nel servizio superfici |
| `--motion-fade-through-threshold` | `0.3` | Uscita 90 ms, ingresso 210 ms dopo i primi 90 ms |
| `--motion-fade-through-scale-enter` | `0.92` | Scala iniziale solo dell'entrante F-FT |
| `--motion-easing-standard` | `cubic-bezier(0.2, 0, 0, 1)` | Avanzamento |
| `--motion-easing-legacy` | `cubic-bezier(0.4, 0, 0.2, 1)` | Traslazioni Shared Axis X |
| `--motion-easing-legacy-accelerate` | `cubic-bezier(0.4, 0, 1, 1)` | Fade uscente Shared Axis X e Fade Through |
| `--motion-easing-legacy-decelerate` | `cubic-bezier(0, 0, 0.2, 1)` | Fade entrante Shared Axis X; fade e scala entranti Fade Through |
| `--motion-distance-shared-axis` | `30px` | Escursione Shared Axis X nell'editor e nel calendario, unità logiche F adattate a CSS px |
| `--motion-shared-axis-fade-threshold` | `0.3` | Confine temporale fra i due fade |
| `--motion-opacity-hidden` | `0` | Opacità iniziale |
| `--motion-opacity-visible` | `1` | Opacità finale |

**Nota storica:** i 160/200 ms furono mantenuti per continuità con gli effetti esistenti. Questa motivazione non sostituisce la conformità Material. Il token locale `medium: 200ms` non corrisponde al Medium M3 e 160 ms non appartiene alla scala ufficiale citata. Le migrazioni future devono usare il profilo completo della nuova specifica, senza tuning empirico né aggiunta preventiva di token inutilizzati.

### 6.2.2 Catalogo delle curve e riferimenti ufficiali

| Curva | Valore di riferimento | Impiego previsto | Stato |
| --- | --- | --- | --- |
| Standard | `cubic-bezier(0.2, 0, 0, 1)` | Movimento fra stati nella schermata | Token CSS usato |
| Standard Accelerate | `cubic-bezier(0.3, 0, 1, 1)` | Uscita discreta | Catalogo documentato; nessun token inutilizzato |
| Standard Decelerate | `cubic-bezier(0, 0, 0, 1)` | Entrata discreta | Catalogo documentato; nessun token inutilizzato |
| Emphasized | Percorso a due segmenti riportato sotto | Spostamento/trasformazione con enfasi | Percorso esatto non implementato; capsule con approssimazione W dichiarata |
| Emphasized Accelerate | `cubic-bezier(0.3, 0, 0.8, 0.15)` | Uscita enfatizzata | Catalogo documentato; nessun token inutilizzato |
| Emphasized Decelerate | `cubic-bezier(0.05, 0.7, 0.1, 1)` | Ingresso enfatizzato | Riferimento di catalogo |
| Linear | `linear`, equivalente a `cubic-bezier(0, 0, 1, 1)` | Relazione uniforme con valore/tempo, quando necessaria | Catalogo documentato; nessun token inutilizzato |

Fonti: [Material Components Android — Motion, curve e durate](https://github.com/material-components/material-components-android/blob/master/docs/theming/Motion.md), [Material Web — easing](https://github.com/material-components/material-web/blob/main/internal/motion/animation.ts). Sono riferimenti del sistema a curve, applicabili senza introdurre simulazioni fisiche M3 Expressive.

Emphasized ufficiale è il percorso `M 0,0 C 0.05, 0, 0.133333, 0.06, 0.166666, 0.4 C 0.208333, 0.82, 0.25, 1, 1, 1`. Un singolo `cubic-bezier()` non lo rappresenta esattamente. Material Web usa `cubic-bezier(0.3, 0, 0, 1)` dichiarandolo un'approssimazione; TURNI non attiva né presenta tale approssimazione come curva esatta. La scelta della rappresentazione web per un futuro uso di Emphasized è da approvare nel relativo caso.

**Stato corrente:** ingresso dialogo con Emphasized Decelerate e avanzamento con Standard furono gli adattamenti della 9.9.4. Non implicano che la coreografia del dialogo sia quella ufficiale Material Web. Il riallineamento dei dialoghi e l'identificazione del profilo progress sono registrati nella matrice normativa; nessuna uscita animata è aggiunta in questa fase.

### 6.2.3 Primitive disponibili e riutilizzo

**Implementato.** Transizione di valore per `width` di `.progress-bar`, servizi WAAPI per Shared Axis X, Fade Through e capsule Tema/Vista. `surface-motion.js` coordina dialoghi W-D e menu W-M, con CSS per il contenitore della superficie e copie uscenti inerti. La sheet mobile delle azioni calendario riusa il servizio AndroidX della sheet del giorno. Il precedente keyframe `motion-surface-enter` e i relativi token 160 ms/8 px/0,98 sono rimossi. Le classi restano circoscritte alle superfici interessate.

L'avanzamento conserva `width` perché il componente aggiorna già quella proprietà. Passare a `scaleX` richiederebbe una modifica del rendering e non è parte della migrazione. Il costo di layout locale resta da valutare manualmente; non è dichiarato risolto o misurato. L'ingresso usa `transform` e `opacity` come prima. Nessuna trasformazione è applicata a contenitori generali, editor, navigazione, elementi fixed o sticky.

Esempi di riuso per un futuro intervento autorizzato, non attivati da questi esempi:

```css
@media (prefers-reduced-motion: no-preference) {
  .future-control {
    transition: opacity var(--motion-duration-medium) var(--motion-easing-standard);
  }
}
```

Il controllo dell'esempio deve possedere uno stato finale leggibile e semanticamente corretto. Ogni superficie richiede il profilo completo del proprio componente ufficiale.

### 6.3 Interruzioni, inversioni e concorrenza

**Obbligatorio:**

1. Accettare subito un nuovo comando valido; non accodare una sequenza di movimenti ormai superati.
2. Limitare la proprietà di un effetto a una regione/componente; animazioni su regioni indipendenti possono convivere se non competono per layout, focus o proprietà.
3. Alla sostituzione, annullare o riutilizzare l'effetto corrente e raggiungere lo stato finale coerente con l'ultimo comando accettato.
4. Invertire dalla posizione corrente quando tecnicamente affidabile; altrimenti interrompere e applicare il nuovo stato senza salto semantico o azione duplicata.
5. Gestire la cancellazione delle promesse e impedire che callback obsolete aggiornino DOM, focus o stato.
6. Rimuovere effetti, stili temporanei, overlay, listener e catture del puntatore alla fine o all'annullamento. Non lasciare `fill` o trasformazioni che alterino il layout successivo.
7. Gestire cambio breakpoint, chiusura superficie, rimozione componente, perdita del puntatore e sospensione/ripresa della pagina portando a uno stato stabile.
8. Aggiornare stato e semantica senza aspettare l'animazione. Le durate non devono governare salvataggi, transazioni o risoluzione delle conferme.

**Applicazione corrente.** Ogni barra conserva la transizione CSS del valore `width`. Dialoghi e menu possiedono effetti WAAPI interrompibili. L'apertura mantiene semantica e focus nativi. La chiusura funzionale è immediata e l'uscita visiva usa una copia DIV inerte, nascosta alle tecnologie assistive e priva di input. Una nuova superficie annulla le copie precedenti. Una chiusura durante l'ingresso usa il fallback immediato. Contratto completo al §8.11 della specifica motion.

Gli effetti WAAPI e i listener temporanei sono rimossi alla conclusione o interruzione. Il servizio dialoghi mantiene la coda funzionale e i risultati esistenti. I controlli restano disponibili dall'apertura. La corrispondenza visiva e il comportamento nativo richiedono ancora prova nei browser obiettivo.

### 6.4 Movimento ridotto e fallback

**Obbligatorio:** rispettare `prefers-reduced-motion` sia in CSS sia nel codice che avvia effetti; gestire anche il cambiamento della preferenza durante l'uso. Eliminare ampie traslazioni, zoom, rimbalzi e ritardi non necessari; mantenere informazione, focus e feedback immediato. Un'eventuale dissolvenza residua deve avere una motivazione e poter essere evitata.

La manipolazione diretta può mantenere una risposta essenziale al gesto, con escursione limitata e senza assestamenti decorativi; deve comunque offrire un comando alternativo. Evitare che la riduzione del movimento renda il trascinamento incomprensibile.

Il fallback è sempre una UI funzionale nello stato finale. Rilevare le API prima dell'uso; non vincolare azioni essenziali a WAAPI, View Transition o gesture. L'installazione PWA non garantisce da sola la disponibilità delle API. Preferire CSS per stati semplici, WAAPI per coordinamento esplicito, View Transition come miglioramento progressivo circoscritto e FLIP solo per reflow utile.

**Implementato.** La barra segue la media query CSS. I servizi WAAPI verificano e osservano le preferenze durante l'effetto. Dialoghi e menu adottano la presentazione statica anche con contrasto forzato, trasparenza ridotta, API incomplete o CSS motion mancante. L'attivazione di una preferenza interrompe gli effetti e rimuove le copie. Focus e stato applicativo conservano il loro contratto.

### 6.5 Catalogo dei pattern futuri

Tutti i dieci pattern seguenti sono **direzione approvata**, con implementazione futura da specificare e approvare per componente. Non escluderli perché il flusso corrente funziona senza movimento.

| Pattern | Quando impiegarlo | Quando evitarlo o limitarlo |
| --- | --- | --- |
| Shared Axis | X per navigazione temporale; Y per una gerarchia verticale reale; Z per cambio di livello | Assi scelti senza relazione al modello mentale; movimento dell'intero editor a ogni comando |
| Fade Through | Cambio fra sezioni indipendenti | Durante digitazione, per aggiornamenti minimi o con dissolvenze che rallentano la lettura |
| Container Transform | Origine e superficie di destinazione chiaramente correlate, ad esempio giorno e dettaglio | Origine assente/non visibile, geometrie instabili o trasformazioni che coprono troppo a lungo i comandi |
| Scale & Fade | Menu e superfici contestuali, apertura e chiusura coordinate | Scale ampie, testo deformato o animazione indiscriminata di ogni scheda |
| Draggable Bottom Sheet | Esplorazione/chiusura diretta del dettaglio con livelli motivati | Conflitti irrisolti con scroll, tastiera e navigazione; assenza di alternativa esplicita |
| Semantic Zoom | Mese, settimana e giorno con data selezionata conservata come ancora | Zoom privo di cambio informativo o gesto obbligatorio per accedere alle viste |
| Animated Layout Reflow | Riordino o variazione di elementi identificabili che l'utente deve seguire | Liste grandi, DOM senza identità stabili, focus instabile o costo di misurazione eccessivo |
| State Transition | Selezione, pressione, attivazione, stato occupato | Ritardo del nuovo stato ARIA/HTML, transizioni che mascherano disabilitazione o errore |
| Touch Feedback | Riscontro immediato e coerente su controlli attivabili | Effetti invasivi, attivazione irreversibile al solo pointerdown o dipendenza dal colore |
| Contextual Action Transition | Comparsa/scomparsa di azioni pertinenti al contenuto corrente | Comandi spostati sotto il dito, ordine del focus instabile o azioni essenziali nascoste senza indizio |

**Raccomandazione:** evitare movimento quando non chiarisce una relazione, disturba lettura/digitazione, compromette precisione o aumenta la latenza nelle operazioni ripetitive. La piacevolezza e la qualità percepita sono benefici validi, da verificare insieme a rapidità e comprensibilità.

### 6.6 Principi UX in Motion applicati

| Principio | Criterio di progetto per TURNI |
| --- | --- |
| Easing | Movimento e arresto coerenti fra componenti |
| Offset & Delay | Sequenze motivate, senza attese sui comandi |
| Parenting | Elementi correlati mantengono una relazione spaziale |
| Transformation | Identità riconoscibile fra origine e destinazione |
| Value Change | Variazioni di valore leggibili e subito corrette |
| Masking | Rivelazioni controllate senza tagliare contenuto o focus |
| Overlay | Gerarchia delle superfici comprensibile |
| Cloning | Copie visive eventuali, prive di semantica duplicata |
| Obscuration | Contesto inattivo distinguibile e contenuto attivo leggibile |
| Parallax | Valutazione caso per caso; nessun obbligo di introduzione |
| Dimensionality | Profondità coerente con navigazione e superfici |
| Dolly & Zoom | Cambio di scala legato a informazione e orientamento |

Questi principi guidano la valutazione, senza obbligare a usare tutti gli effetti. Nelle interazioni dirette la posizione segue il gesto; nelle transizioni autonome il sistema gestisce tempo e curva. L'assestamento dopo il rilascio appartiene alla seconda categoria.

### 6.7 Shared Axis X dell'editor — Fase 9.9.5

**Sezione storica superata dalla 9.9.5a:** descrive la prima versione non approvata. Il comportamento corrente usa 300 ms, 30 CSS px, curve Legacy separate e stacking push/pop; vedere `motion-specification.md`, §8.3–8.4, per il contratto e la chiusura. La correzione preserva le regioni, il focus, lo scroll e le logiche applicative qui descritte, ma sostituisce parametri, composizione e retarget delle interruzioni. Cache alla chiusura 9.9.5a: v32; corrente dopo la 9.9.6: v33. Approvazione visiva dell'utente e validazione tecnica della 9.9.5a registrate, senza dedurre prove su ogni browser/dispositivo.

**Implementato ma non approvato.** Questa sezione conserva l'inventario della 9.9.5; parametri e coreografia non devono essere riutilizzati come Shared Axis normativa. La proposta sostitutiva completa F-SA X è in `motion-specification.md`, §8, e richiede approvazione prima di modificare il codice. Il servizio `createSharedAxisTransition(content, viewport)` coordina oggi l'uscita e l'ingresso durante un cambio valido della giornata. `manual.js` invoca `run(update, { direction: step })` nel percorso già autorizzato di `moveDay()`. Il callback sincrono incrementa l'indice e richiama `showDay()` immediatamente e una sola volta. Validazione, dialoghi, coordinatore, salvataggi e conflitti mantengono le proprie regole; nessuna operazione attende il movimento.

**Regioni:** `manualDayBody` contiene soltanto il contenuto contestuale dentro lo scorrimento esistente `manualDayContent`. Intestazione, data, annuncio, barra di avanzamento, completamento, chiusura e navigazione restano esterni. Lo scorrimento reale non viene animato né sostituito. Il contenitore interno è un flow-root per contenere i margini; il viewport è posizionato relativamente per ospitare la copia assoluta. Non sono introdotti nuovi controlli o trasformazioni dell'intero editor.

**Parametri:** 200 ms complessivi, senza ritardo, curva Standard per entrambi gli effetti. In avanti l'uscente va da 0 a −16 px con opacità 1 → 0; l'entrante da +16 px a 0 con opacità 0 → 1. Indietro i segni sono invertiti. La distanza è inferiore alla larghezza dello schermo; nessuna scala o elasticità. Tutti i parametri motion provengono dai token CSS letti sul contenuto; nessun valore temporale o distanza è incorporato in `manual.js`.

**Copia uscente:** viene clonata soltanto la regione centrale prima del render; la copia è assoluta nello stesso viewport, ritagliata, `inert`, `aria-hidden` e senza pointer events. Vengono rimossi ID, nomi dei campi, associazioni a form/etichette, relazioni ARIA e attributi di annuncio/handler. I controlli copiati sono esclusi dal tab; i radio non entrano nei gruppi reali. I listener JavaScript non sono clonati. La copia riproduce lo scroll precedente senza alterare quello reale, che `showDay()` riporta all'inizio secondo il comportamento già approvato. Le regole grafiche della regione usano classi, così la rimozione degli ID non richiede ID duplicati. Nessun annuncio o focus viene affidato alla copia.

**Interruzioni:** una chiamata `run()` annulla l'effetto precedente prima di acquisire la nuova copia. Non si accodano animazioni; l'ultimo cambio valido determina i dati e i controlli reali. La sostituzione riparte dallo stato stabile dell'ultima giornata accettata, senza tentare l'inversione di due snapshot con identità diverse. `cancel()` invalida prima la proprietà dell'effetto, poi rimuove listener/observer, annulla le animazioni, elimina la copia e la classe temporanea di contenimento. Risoluzione e rifiuto delle promesse `finished` possono pulire soltanto l'effetto ancora corrente. Non ci sono timer, `commitStyles()` o stili inline motion da conservare.

**Interazione e ciclo di vita:** focus e scroll restano gestiti dall'editor. La navigazione conserva la posizione del focus sui comandi esterni; non viene chiamato `focus()` dal servizio. Un'interazione pointer/tastiera/focus/scroll gestuale sul contenuto reale interrompe il movimento prima di usare i campi. Un focus già interno alla regione esclude l'effetto per evitare di muovere il controllo attivo. Resize, scroll della finestra, variazioni del VisualViewport, pagehide e visibilitychange cancellano l'effetto. Un observer temporaneo degli attributi degli antenati rimuove l'effetto quando la regione viene nascosta; `hideSections()` lo annulla esplicitamente per reset, uscita e completamento. Le risorse di osservazione sono attive solo durante il movimento e vengono rimosse anche in caso di errore.

**Fallback e movimento ridotto:** `run()` esegue sempre il render sincrono; non anima senza WAAPI, supporto a `inert`, preferenza `no-preference` osservabile, token validi o regione visibile. Un errore nella preparazione/animazione produce il normale contenuto finale; gli errori del callback applicativo continuano a propagarsi. Attivare il movimento ridotto durante l'effetto cancella subito entrambe le animazioni e rimuove la copia. Disattivarlo non rianima una navigazione già conclusa. L'assenza del foglio motion lascia il cambio immediato per mancanza dei parametri necessari.

**Riutilizzo autorizzato futuro:** il contenuto da animare deve essere il primo elemento figlio del viewport e quest'ultimo deve avere la classe `motion-shared-axis-viewport`; la sua struttura deve poter essere clonata senza effetti collaterali e conservare l'aspetto tramite classi. Non usare questa ricetta per canvas, media o superfici la cui riproduzione richieda una strategia diversa senza un progetto specifico.

```js
const transition = createSharedAxisTransition(content, viewport);
// Solo dopo la validazione applicativa, con callback sincrono.
transition.run(() => renderAcceptedState(), { direction: 1 });
// Alla chiusura/reset del componente:
transition.cancel();
```

**Limiti:** una copia del DOM centrale viene creata per ogni navigazione animata e rimossa entro la durata dell'effetto o prima. Non vengono misurati frame o prestazioni automaticamente. Molte tipologie/righe, margini, focus ring, scrollbar e tastiera virtuale richiedono verifica reale. Il contenimento orizzontale è temporaneo; nessuna animazione di altezza, modifica dei fixed/sticky, blocco globale o `will-change` permanente. Dialoghi, calendario, navigazione principale e gesti restano fuori dal perimetro.

## 7. Interaction System

**Callback autonomo `/recovery/` (v63, non verificato).** Documento separato, senza inizializzare l'app o la sessione ordinaria. Stessa card e controlli del client, tema di sistema attraverso i token esistenti, nessuna nuova animazione: caricamento del documento, disclosure del form e feedback statici. Un solo live status esterno al form. La password appare soltanto dopo identità e scadenza verificate; conferma e validazione native, requisiti effettivi decisi dal server. Campi svuotati all'avvio del tentativo, annullamento sempre disponibile e nessuna riapertura da risultati tardivi. Il focus iniziale va al titolo se non è già stato spostato, poi al primo campo; errori locali focalizzano il campo pertinente. Esiti terminali riportano al titolo solo se il controllo attivo viene nascosto; il link di ritorno mantiene il focus. Annulla/Esc, uscita e pagehide chiudono il contesto temporaneo senza promettere rollback remoto o revoca di rete confermata. Percorso per un nuovo link sullo stesso client di sviluppo, con avviso che l'invio resta bloccato. Contratto completo, scrubbing e limiti PWA nel [piano cloud §21](cloud-plan.md). Nessuna verifica reale di contrasto, tastiera, focus, screen reader o PWA dichiarata.

**Account, preparazione invio recupero (v62, non verificata).** La scelta Password dimenticata? adatta lo stesso modulo email, nasconde/svuota la password e ne esclude la validazione. Non è una nuova destinazione: disclosure e messaggi sono immediati e statici; resta invariato il Fade Through già usato tra Account e calendario. Nessuna nuova ricetta motion. Il focus entra nell'email; durante un invio configurato passa ad Annulla e, al termine, torna al submit soltanto se non è stato spostato altrove. Annulla/Esc, uscita e ritorno locale restano raggiungibili durante l'attesa. Il form espone lo stato occupato; il live status è esterno al form per poter annunciare avanzamento/esito senza duplicare regioni. Il successo è neutro rispetto all'esistenza dell'account. Controlli e focus usano gli stili correnti anche in contrasto forzato. Il callback non esiste ancora: su scelta esplicita dell'utente il submit è **bloccato** con configurazione HTML vuota e spiegazione accessibile; nessuna email viene inviata. Bootstrap, invalidazione dei risultati tardivi, configurazione e verifiche ancora aperte nel [piano cloud §20](cloud-plan.md#20-account--preparazione-ui-dellinvio-del-link-con-blocco-esplicito). Nessuna verifica screen reader o browser/PWA dichiarata.

| Interazione | Regola condivisa |
| --- | --- |
| Pressione | Riscontro visivo immediato; distinguere pressione da attivazione. Conservare la possibilità di annullare il gesto prima del rilascio quando appropriato |
| Selezione | Aggiornare insieme dati di UI, classe/stile e attributo semantico. Un controllo selezionato non deve richiedere il completamento del movimento per essere riconosciuto |
| Focus | Ripristinare il controllo equivalente dopo ricostruzione solo se il controllo sostituito possedeva il focus; in sua assenza scegliere vicino logico o riferimento stabile. Non sottrarre focus a un'altra interazione e non puntare elementi nascosti/disabilitati |
| Dialoghi e focus | Preservare il servizio funzionante, focus iniziale, Escape e ritorno al chiamante. Il motion non modifica la politica delle conferme |
| Scorrimento | Preservare la posizione quando il contesto rimane; riportare il contenuto all'inizio solo quando il cambio lo richiede. Non azzerare scroll a ogni render. L'editor mantiene il reset mirato al cambio giorno già approvato |
| Gesture | Definire asse, soglia e proprietà del gesto; rispettare scroll e pinch zoom del browser. Gestire pointercancel e perdita della cattura; vietata la disattivazione globale dello zoom per facilitare un effetto |
| Trascinamento | Risposta diretta, limiti comprensibili, rilascio/annullamento coerenti; livelli e soglie della sheet da approvare. Chiusura e cambio livello disponibili anche senza trascinamento |
| Espansione/contrazione | Stato esposto con semantica nativa o aria-expanded appropriata; contenuto chiuso non focalizzabile. Preservare i riepiloghi consultabili dell'editor |
| Apertura/chiusura | Definire origine, destinazione del focus e modalità; evitare superfici invisibili che intercettino input. Chiudere la superficie corretta senza sovrapporre gestioni concorrenti |
| Navigazione temporale | Conservare data e relazione precedente/successivo; direzione visiva coerente. Comandi rapidi sostituiscono il movimento precedente e non cancellano la bozza |
| Azioni contestuali | Posizione e ordine prevedibili; specificare il soggetto nei nomi accessibili ripetuti. Il contenuto aggiornato non deve spostare involontariamente il comando in uso |
| Conferme | Per decisioni rilevanti/distruttive, descrivere conseguenza e azioni; conservare il comportamento sicuro esistente. Nessun cambiamento alle regole di conferma implicito in una modifica visiva |
| Errori | Testo chiaro, recupero possibile e associazione al campo quando pertinente; focus mirato solo dove utile. Non affidarsi al solo colore o all'animazione |
| Feedback non bloccante | Preferirlo per esiti ordinari quando sicuro; distinguere bozza, operazione conclusa e persistenza effettiva. Annunci proporzionati; collocazione che non copra comandi. La sostituzione dei successi modali esistenti richiede specifica approvata |

**Obbligatorio per l'editor mobile:** mantenere tre zone riconoscibili, data corrente e comandi raggiungibili, contenuto centrale scorrevole, compatibilità con tastiera/altezza ridotta, riepiloghi accessibili e guardie d'uscita. Nessun Collapsible Header che comprometta questi risultati senza nuova progettazione e verifica esplicitamente approvate.

### Navigazione della griglia Mese tramite gesto

**Implementato nell'incarico successivo alla v39.** Solo il `#calendar` vivo in vista Mese riconosce un trascinamento orizzontale touch/penna o con pulsante principale del mouse. Soglie e fonti sono al §8.10 della specifica motion. Il riconoscimento usa 18 CSS px touch/penna e 1 px mouse, come il riferimento FE. Il comando è confermato al rilascio dopo almeno metà larghezza iniziale della griglia. Un gesto produce al massimo un mese. Un gesto breve, invertito o annullato conserva il periodo.

Il feedback durante il riconoscimento è statico, con cursore grabbing sul desktop. Dopo il rilascio accettato si riusa la Shared Axis X delle frecce e il medesimo aggiornamento della data. Il focus rimane nel flusso esistente, incluso il fallback statico per focus interno alla griglia. Scroll verticale e pinch restano al browser con `pan-y pinch-zoom`. Tap e attivazioni da tastiera aprono il dettaglio secondo il contratto esistente. Il click della sequenza di drag è soppresso. Sheet, altre modali, Settimana, Elenco e operazioni occupate escludono il gesto. Le frecce restano disponibili come alternativa.

**Verifiche automatiche correnti.** 23 test del riconoscitore e 3 integrazioni applicative mirate superati. La suite completa conclusiva e i controlli sintattici/diff sono registrati al §8.10. Cache v40 con 32 risorse e nuovo `calendar-swipe.js` nel precache. Le modifiche locali precedenti sono preservate.

**Approvazione manuale v40.** L'utente ha provato lo swipe in Mese e approva direzione, sensibilità e passaggio al mese successivo o precedente. L'esito riguarda questi aspetti osservati. Restano aperte le prove specifiche non confermate, inclusi gesti di sistema ai bordi e altri dispositivi, arbitraggio con lo scroll, focus nativo e prestazioni. Le altre verifiche già aperte conservano il proprio stato.

## 8. Roadmap incrementale

La sequenza seguente è una proposta di pianificazione. Ogni tappa richiede un incarico approvato, una specifica circoscritta, verifica e approvazione prima di estendere il lavoro. La classificazione di alcuni pattern nell'audit 9.9.1 non li esclude dalla direzione futura qui approvata.

| Tappa | Ambito | Criterio di verifica e approvazione |
| --- | --- | --- |
| 1. Accessibilità e coerenza visiva | Nomi accessibili del calendario, tipologie mancanti, anteprima/esito ripristino, azioni ripetute e colori PWA | Informazioni equivalenti fra viste, annunci/focus verificati, palette invariata e metadati coerenti |
| 2. Consolidamento componenti | Token tipografici, pulsanti, campi, superfici e messaggi; approvazione dei valori mancanti | Confronto delle varianti nei due temi e alle larghezze previste; nessuna modifica alle regole applicative |
| 3. Fondazione Motion System | Token, ricette, proprietà degli effetti, annullamento, preferenze e fallback | Prova di interruzione/inversione, pulizia e movimento ridotto; stato finale corretto senza API |
| 4. Transizioni editor | Shared Axis tra giornate approvata; Modifica approvata manualmente v42 (§8.12); Inserimento approvato visivamente v43 (§8.13); Completamento approvato visivamente v44 (§8.14); Fade Through dettagli con esito visivo positivo su smartphone v45 (§8.15); Ripristino implementato, prova visiva aperta (§8.16) | Comandi rapidi, focus e bozza conservati; verifica smartphone con tastiera e zone stabili |
| 5. Transizioni navigazione | Fade Through fra sezioni e stato dell'indicatore | Nessun doppio comando, focus coerente, protezioni della bozza conservate e fallback immediato |
| 6. Menu, dialoghi e superfici | W-D/W-M implementati, sheet azioni mobile con AndroidX, approvazione visiva v41 registrata, prove specifiche aperte (§8.11) | Escape, backdrop, riapertura rapida, coda dei dialoghi e ripristino focus invariati |
| 7. Motion Design calendario | Continuità temporale e reflow utile; conservazione della data selezionata | Mese/settimana/elenco, tastiera, periodi rapidi e molti turni; profilazione mobile |
| 8. Bottom Sheet e gesture | Trascinamento, assestamento e livelli approvati | Scroll annidato, pointercancel, tastiera, rotazione, safe area e alternative ai gesti |
| 9. Container Transform e Semantic Zoom | Relazione giorno/dettaglio e livelli temporali | Ancora riconoscibile, assenza di duplicati accessibili, fallback e interruzioni verificati |
| 10. Verifica e consolidamento | Coerenza complessiva, documentazione e regressioni | Matrice browser/dispositivi, suite pertinente e completa richiesta, prestazioni e approvazione finale |

Il miglioramento della qualità percepita va valutato con l'uso reale: orientamento, prevedibilità, piacevolezza, precisione e rapidità nelle operazioni ripetitive. Nessuna soglia di fluidità viene dichiarata raggiunta senza misure.

## 9. Verifica e manutenzione

**Obbligatorio:** distinguere verifiche statiche, test automatici, prove browser e prove su dispositivo reale. Non usare il database simulato per dichiarare verificata una proprietà di IndexedDB reale. Non usare dati o profili personali per prove distruttive.

Per interventi UI verificare quanto pertinente:

- 320, 393, 600 e 1280 px e confini dei breakpoint interessati; chiaro e scuro;
- tastiera, ordine/focus visibile, nomi accessibili e annunci; screen reader per i flussi interessati;
- testo ingrandito, zoom, nomi lunghi, stati vuoti/errore/occupato e molti turni;
- Android e iOS, PWA installata, tastiera virtuale, safe area e orientamento;
- movimento ridotto, fallback API, comandi rapidi, cancellazione e sospensione/ripresa;
- layout/paint, input e scorrimento su dispositivo mobile di capacità contenuta;
- nessuna regressione su persistenza, ripristino, esportazioni, guardie e dialoghi.

**Modalità corrente, stabilita dall'utente nella Fase 9.9.4:** tutte le verifiche sono manuali a cura dell'utente. Non eseguire test automatici, non avviare server o browser, non usare automazioni grafiche, non simulare dispositivi e non richiedere autorizzazioni per queste operazioni. Mantenere coerenti i test esistenti interessati senza eseguirli. La suite potrà essere eseguita nuovamente soltanto dopo una nuova istruzione dell'utente; non dichiararne l'esito sulla base di esecuzioni precedenti. Nuovi file applicativi richiedono valutazione del precache e aggiornamento del Service Worker secondo la strategia esistente, nel relativo incarico autorizzato.

**Eccezione esplicita conclusiva della 9.9.5a:** dopo approvazione visiva positiva, l'utente ha autorizzato la validazione tecnica automatica. Eseguiti 447 test (30 nuovi sul servizio motion), 46 controlli sintattici e controllo del diff; esito positivo e fase chiusa. I test motion usano oggetti DOM/WAAPI controllati e non sostituiscono il rendering reale o prove con screen reader. Nessun parametro approvato è cambiato. Questa autorizzazione non avvia la 9.9.6 né amplia automaticamente le verifiche dei futuri incarichi.

**Incarico separato 9.9.6:** validazione iniziale di 478 test (31 nuovi), 46 controlli sintattici e diff positiva. Approvazione visiva successivamente registrata; restano i controlli manuali specifici non confermati (§8.5), senza chiusura complessiva implicita.

**Incarico successivo esplicito:** autorizzati i tre blocchi tipografia/spunte, capsule Tema/Vista e Fade Through locale, con test e suite completa. Eseguiti **501 test (23 nuovi)**, 46 controlli sintattici e diff; esito positivo e successiva approvazione visiva dell'utente. Nessun browser/server avviato per l'incarico; simulazioni DOM/WAAPI/IndexedDB non certificano rendering, screen reader o PWA reale. Le verifiche reali specifiche non confermate restano aperte.

**Esito delle fasi 0–1.** L'utente ha confermato esito visivo positivo anche per la Shared Axis X temporale. Il §8.7 conserva il relativo risultato automatico di 521 test, i 46 controlli sintattici e la cache storica v35. Restano aperte le prove reali specifiche non confermate, incluse quelle della 9.9.6. Il successivo incarico A–C introduce la sheet e il blur descritti al §8.8.

### Procedura manuale della Fase 9.9.4

1. Nel profilo dedicato alle prove, aprire la versione aggiornata e completare il normale aggiornamento del Service Worker chiudendo e riaprendo tutte le istanze dell'app quando necessario. Negli strumenti del browser controllare cache `turni-gloria-v30` e presenza di `styles/motion.css`: attesi caricamento corretto e nessun errore di risorsa. Non cancellare i dati personali.
2. Con movimento normale, avviare un inserimento su più giorni e avanzare/retrocedere rapidamente. Attesi progresso aggiornato, variazione breve della barra e assenza di comandi bloccati, code o alterazioni della bozza. Testare anche l'avanzamento mentre la barra si sta muovendo.
3. Aprire un dialogo di conferma non distruttivo e annullarlo subito, anche con Escape. Ripetere apertura e chiusura; aprire anche ICS e chiuderlo. Attesi ingresso breve, testo subito utilizzabile, chiusura immediata, ripristino del focus e assenza di superfici invisibili che intercettino input. Non confermare operazioni distruttive per questa prova.
4. Attivare il movimento ridotto sul dispositivo prima di ripetere i due casi: attesi barra immediata e dialoghi senza traslazione/scala/dissolvenza, con stessi focus e comandi. Cambiare la preferenza mentre un effetto è in corso (eventualmente rallentandolo tramite il pannello animazioni del browser): atteso stato finale immediato e nessuna interazione persa. Ripristinare la preferenza desiderata al termine.
5. Negli strumenti del browser disabilitare temporaneamente il solo foglio `motion.css` e ripetere i due casi. Attesa UI statica funzionante, senza contenuti invisibili o comandi indisponibili. Ripristinare il foglio e ricaricare prima di proseguire.
6. Ripetere in chiaro/scuro e su telefono: data, comandi, tastiera, scorrimento e riepiloghi dell'editor devono mantenere l'ergonomia approvata. Il cambio giorno, la navigazione e le viste del calendario devono conservare il comportamento precedente, senza nuovi effetti.
7. Con v30 già attiva e caricata, provare la riapertura offline. Attesi CSS motion e app disponibili dalla cache. Su telefono di capacità contenuta osservare risposta ai comandi e fluidità; eventuali rallentamenti vanno annotati senza presumere una frequenza di rendering.

I parametri possono essere osservati nel pannello stili/animazioni. La barra usa 200 ms Standard. Dialoghi e menu usano le tracce 500/150 ms del §8.11 della specifica motion. La versione della cache va controllata negli strumenti del browser. Le verifiche 9.9.3 rimaste aperte conservano il proprio stato.

Aggiornare questo documento quando cambia un contratto approvato. Mantenere `AGENTS.md` sintetico e collegato a questa fonte, evitando specifiche duplicate.

### Procedura manuale della Fase 9.9.5

**Storico:** la verifica dell'utente ha dato esito insoddisfacente e la fase non è approvata. Questi passi documentano il comportamento tentato; per la correzione si dovrà verificare la conformità alla ricetta F-SA della specifica normativa, senza cercare nuovi valori per tentativi. Nessuna nuova prova dell'app è stata avviata nella Fase 9.9.4a.

1. Usare dati di prova e aggiornare normalmente la PWA: attesi cache `turni-gloria-v31`, `styles/motion.css` e `src/services/motion.js` disponibili; nessuna cancellazione dei dati. Le istruzioni 9.9.4 con v30 restano riferite alla fase precedente.
2. Scegliere una data che consenta più giorni, aprire l'inserimento e premere Avanti: attesi contenuto uscente a sinistra ed entrante da destra, durata breve; data e avanzamento subito corretti, comandi immobili. Premere Indietro: direzione opposta. L'apertura iniziale non deve animarsi con Shared Axis.
3. Premere rapidamente Avanti/Indietro, anche alternandoli: atteso ultimo giorno valido coerente con riepiloghi e data, senza code, copie residue, sovrapposizioni interattive o attese introdotte dal motion.
4. Aggiungere una bozza, navigare e tornare; includere giorni con turni salvati e riepiloghi lunghi. Attesi bozza e turni invariati, riepiloghi del giorno corretto e scroll all'inizio solo dopo cambio riuscito. L'uscente può mostrare per un istante lo scroll precedente ma non deve intercettare input.
5. Selezionare un turno orario e lasciare un orario mancante/non valido, poi tentare di avanzare; provare anche una sovrapposizione nota. Attesi avviso esistente, stessa data, bozza conservata, focus al controllo previsto e nessuna nuova transizione di giornata. Con orari modificati senza selezione verificare Resta qui/Scarta e continua: animazione solo per la navigazione confermata.
6. Attivare movimento ridotto, navigare e cambiarne la preferenza durante un effetto (se utile rallentandolo manualmente dal pannello Animazioni): attesi aggiornamento immediato senza traslazioni/dissolvenze e rimozione della copia corrente. Senza il foglio motion o su browser privo delle API richieste, atteso stesso flusso statico.
7. Durante un effetto entrare in un campo o iniziare a scorrere; chiudere/riprendere l'editor, cambiare sezione o ridimensionare/ruotare. Attesi interruzione pulita, controlli funzionanti e nessuna immagine uscente in altri pannelli. Nessuna conferma deve dipendere dal completamento dell'effetto.
8. Ripetere nei due temi e su smartphone piccolo con tastiera virtuale aperta: attesi data, avanzamento, completamento, chiusura e Indietro/Avanti stabili, nessuno scroll orizzontale e campi raggiungibili. Con tastiera e screen reader verificare una sola nuova data e nessun elemento della copia nel percorso di focus/lettura.
9. Con v31 attiva provare offline. Attesi editor e servizio disponibili dalla cache, con gli stessi fallback. Annotare eventuali ritardi su dispositivi di capacità contenuta; nessuna verifica automatica o simulazione è stata eseguita dall'agente.

### Registrazione autonoma e ripresa della PWA

**Incarico autorizzato.** Implementati soltanto i candidati 1–2 del confronto con Iron Legacy. Il riferimento locale è il commit `103250b4f16e651ebbae029dc4a73f068432b46b`, `src/services/app-update.js`, consultato dal ramo `origin/sviluppo-iron-legacy`. TURNI conserva la propria politica di aggiornamento e cache.

**Architettura implementata.** `index.html` carica `src/services/app-update.js` come script classico autonomo prima dei moduli principali. Lo script è privo di import applicativi. La registrazione è stata rimossa da `src/app.js`. All'evento `load`, oppure subito se il documento è già completo, registra `./sw.js` con `updateViaCache: 'none'`. La registrazione iniziale effettua già il controllo nativo. Il successivo `registration.update()` viene richiesto quando il documento torna visibile. Un marcatore per documento e una guardia di avvio impediscono duplicazioni anche se lo script viene valutato nuovamente o l'evento di caricamento viene ripetuto.

**Limitazione delle richieste.** Scelta tecnica locale di un intervallo minimo di **60 secondi dalla conclusione dell'ultimo tentativo**, applicato anche agli errori. Una richiesta pendente esclude richieste concorrenti. I documenti nascosti e le registrazioni con un worker `installing` o `waiting` sospendono il controllo alla ripresa. Dopo una registrazione fallita, una successiva ripresa oltre l'intervallo consente di ritentare. I controlli sono per documento, avviati dagli eventi del ciclo pagina, senza timer periodici o stato persistente aggiunto.

Il conteggio usa `Date.now()` per includere la sospensione del dispositivo. Un arretramento dell'orologio consente un nuovo tentativo e riallinea l'intervallo alla sua conclusione. Questa scelta considera le differenze documentate dei clock durante lo sleep. [MDN sul comportamento di performance.now durante la sospensione](https://developer.mozilla.org/en-US/docs/Web/API/Performance/now#ticking_during_sleep).

**Contratto conservato e revisione v64.** Il contratto originale v37 prevedeva cache-first. Dalla v64 le risorse applicative note usano rete prima e shell installata come fallback offline, senza aggiornamenti parziali della cache; documento canonico alla radice dello scope, alias `index.html`. Compromessi e limiti nel piano cloud §23. L'attivazione resta gestita dal browser. Il bootstrap gestisce soltanto registrazione e richiesta di verifica. I risultati della verifica vengono lasciati al normale ciclo di installazione e attesa, senza messaggi di attivazione, `skipWaiting`, `clients.claim` o ricaricamenti automatici. Bozze, dati IndexedDB e comandi applicativi restano di competenza dei rispettivi componenti. Lo script fu incluso nel precache **`turni-gloria-v37`**, **31 risorse**; la v64 conserva le 54 risorse della v63.

**Verifiche automatiche.** I 15 nuovi casi di `tests/app-update.test.mjs` coprono ordine/caricamento autonomo dello script, errore simulato del modulo principale, riprese ravvicinate e nascoste, registrazione e verifica pendenti, worker in installazione o attesa, assenza di messaggi/reload, errori offline e ritentativi, duplicazioni, sospensione e orologio arretrato, caricamento tardivo e browser senza SW. Il caso esistente di registrazione in `tests/service-worker.test.mjs` è adattato al nuovo punto d'ingresso. Precache e ciclo del worker sono verificati dagli stessi test di coerenza, offline e assenza di attivazione forzata. Esito mirato di **29 test superati**, seguito dalla suite completa con **567 superati, 0 falliti, 0 cancellati e 0 saltati**, uscita 0. **51 file JS/MJS** superano i controlli sintattici. Il controllo del diff considera correttamente i terminatori CRLF e include i nuovi file.

I test usano VM, eventi, clock e cache controllati. L'errore del modulo principale è indotto in una VM separatamente dallo script di aggiornamento. Il caricamento dei moduli del browser e la sospensione Android effettiva restano prove manuali. Nessun server o browser dell'app è stato avviato dall'agente. Restano aperte anche le prove reali precedenti dei §8.5–8.8 della specifica motion.

**Verifica manuale dell'utente.** Dopo l'intervento sul Service Worker, l'utente ha provato TURNI e riferisce esito positivo nell'uso normale. Gli aggiornamenti con bozze aperte e con più istanze **non sono ancora stati provati**. Le altre prove specifiche della procedura seguente restano aperte finché confermate esplicitamente. La registrazione di questo esito aggiorna soltanto la documentazione.

**Procedura manuale rimanente.** Utilizzare dati di prova e preservare i dati dell'app.

1. Completare il normale aggiornamento a v37, chiudendo tutte le istanze controllate quando necessario. Attesi 31 asset precacheati, incluso `app-update.js`, e una sola registrazione per lo scope.
2. Su una copia di prova con browser DevTools, impedire il caricamento di un modulo principale mantenendo disponibili HTML e `app-update.js`. Attesa la registrazione/verifica SW anche con app non avviata. Ripristinare il modulo al termine.
3. Lasciare aperta la PWA Android, passare a un'altra app e tornare più volte entro 60 secondi dal tentativo concluso. Attesa nessuna richiesta aggiuntiva esplicita di update. Tornare dopo almeno 60 secondi. Attesa una richiesta di verifica. I controlli autonomi del browser possono produrre traffico ulteriore.
4. Ripetere dopo sospensione dello schermo prolungata, offline e ritorno online. Attesi errori gestiti, interfaccia utilizzabile e nuovo tentativo alla successiva ripresa utile.
5. In un ambiente di prova distribuire una nuova versione mentre sono aperte una bozza e più istanze. Attesa versione in attesa secondo il ciclo nativo, bozza conservata, nessun cambio forzato del controller o reload. Chiudere le istanze e riaprire per verificare l'attivazione naturale.
6. Con la versione aggiornata attiva, verificare offline calendario, inserimento/modifica, backup e ripristino. Attesa shell completa installata dal worker attivo e normali protezioni delle bozze; online la v64 può leggere risorse più recenti senza riscrivere questa shell offline.

La validazione automatica è positiva e la verifica manuale dell'utente nell'uso normale è registrata. Rimangono aperti gli aggiornamenti con bozze aperte e più istanze, insieme alle altre prove specifiche non confermate. La soglia 60 secondi e il trattamento dei worker in attesa sono decisioni tecniche di questo intervento.

## 10. Decisioni ancora da approvare

- Valori definitivi dei ruoli tipografici e dei livelli di elevazione aggiuntivi.
- Nessuna decisione pendente per la chiusura 9.9.5a: porting F-SA X e retarget Web documentato hanno approvazione visiva e validazione tecnica positiva. Restano i limiti di copertura riportati nella specifica, senza tuning empirico dei parametri ufficiali.
- Scelta globale dello schema Expressive/Standard e porting dei componenti: usare fonti e profili della specifica normativa; barra e dialoghi locali richiedono riallineamento ove divergenti.
- Livelli, soglie, maniglia e politica di chiusura delle sheet trascinabili.
- Relazione precisa fra viste e ancora temporale nel Semantic Zoom; mappatura del Container Transform.
- Eventuale sostituzione dei successi modali con feedback non bloccanti, con testi e annunci.
- Eventuale introduzione di un FAB o sostituzione sistematica delle icone.

La Fase 9.9.4a adotta Material Motion come norma vincolante. La 9.9.5a è chiusa. Viste, capsule, tipografia e navigazione temporale hanno approvazione visiva positiva. Restano i controlli reali specifici non confermati, compresi quelli della 9.9.6 (§8.5). L'incarico A–C ha autorizzato documentazione, sheet mobile del giorno e blur modale condiviso (§8.8), anticipando una parte circoscritta delle superfici della tappa 6. L'incarico PWA seguente riguarda i soli candidati 1–2 documentati nella sezione 9. Coreografia dei dialoghi generali e successive fasi richiedono un nuovo incarico. Classificazione e limiti di reflow e Semantic Zoom restano nella specifica normativa.
