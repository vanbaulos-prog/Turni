# TURNI — Specifica normativa di adozione del Material Motion System

**Tipologie cloud ed eliminazione turno v94:** riuso delle conferme W-D del §8.11, Material Web `86a9ab8b346eb38c333f1fa81d870ef52587fc12` (`dialog/internal/animations.ts`, `dialog/internal/dialog.ts`), tramite il servizio già presente. Nessun nuovo profilo, curva, durata o animazione; blur/tinte/reduced motion conservati. Confronti e recuperi sono regioni statiche con annunci immediati: non entrano nelle copie uscenti dell’editor. Applicazione della ricevuta e disponibilità dei comandi non attendono effetti. Eliminazione confermata riusa il ritorno contestuale esistente; con campi modificati durante l’attesa l’editor resta disponibile. V93 approvata dall’utente; v94 da verificare manualmente, inclusi focus nativo, tastiera, screen reader e PWA. Cache v94/69 risorse; piano cloud §68.

**Dialogo post-creazione v93:** riuso del dialogo generale W-D al §8.11, Material Web `86a9ab8b346eb38c333f1fa81d870ef52587fc12` (`dialog/internal/animations.ts`, `dialog/internal/dialog.ts`), tramite il servizio `createMaterialDialogMotion` esistente. Nessuna nuova durata/curva o variazione a blur/tinte/reduced motion. La scelta apre solo dopo commit e letture validi e fuori dal coordinatore di creazione. Risoluzione dopo chiusura nativa, indipendente dalla copia uscente inerte; Apri attiva immediatamente il percorso sicuro esistente. Adattamento Web circoscritto: `dismissOnBackdrop:true` soltanto per questa richiesta, pressione e click esterni al rettangolo del dialogo e appartenenti alla stessa richiesta; Esc/backdrop restituiscono false (Resta). Pressione interna trascinata fuori e pointercancel non chiudono; fallback tastiera e pulsanti sempre disponibile. Le altre conferme mantengono il comportamento precedente. Cache v93/67, piano cloud §67; nessun test o collaudo browser eseguito dall’assistente.

**Azioni cloud v92:** riuso integrale di W-D e W-M (§8.11, Material Web `86a9ab8b346eb38c333f1fa81d870ef52587fc12`, `dialog/internal/animations.ts`, `dialog/internal/dialog.ts`, `menu/internal/menu.ts`) e della sheet AndroidX/profilo/solver del §8.8 (`SheetDefaults.kt`/`MotionScheme.kt`, pin C della tabella fonti). Nessuna nuova durata, curva, molla o animazione; blur/tinta e reduced motion invariati. Prompt e conferma nominativa chiudono con il contratto applicativo esistente; esiti e recuperi sono supporting text statici con annunci e focus immediati. La scelta post-creazione resta nei comandi nativi del gruppo di esito, non apre automaticamente una destinazione. Dati, ricevute e ripristino dei comandi non attendono gli effetti. Cache v92/67 risorse; piano cloud §66. Test scritti senza eseguirli, prove native/browser/PWA ancora aperte.

**Correzione tecnica v91:** nessuna nuova durata/curva/gestualità. La guardia permette ora al click di ⋮ cloud di raggiungere menu W-M o sheet AndroidX già adottati in v90; apertura/chiusura e reduced motion restano i servizi ai pin esistenti. Ripristino del dettaglio e disponibilità del profilo sono stati applicativi immediati, senza effetti aggiunti. Completamento e ritorno Inserimento riusano Shared Axis X e regole di focus già approvate. Cache v91/63 risorse; piano cloud §65, nuovi test non eseguiti e prove reali dei tre percorsi ancora da ripetere.

**Catalogo/navigazione v90:** il catalogo riusa W-M (`createMaterialMenuMotion`, Material Web al pin W del §8.11) su desktop e la sheet AndroidX Material 3 tramite `createDaySheetMotion` al pin/profilo del §8.8 su mobile. Stessi parametri, solver, blur 2 px, tinte e fallback: nessun tuning o curva nuova. Adattamento Web: la stessa lista di pulsanti passa dall'ancoraggio desktop al dialog nativo mobile; cambio larghezza/contesto e scelta di azione chiudono tecnicamente senza bloccare il risultato, dismiss esplicito usa il solver. Esc modale è gestito da cancel nativo, non dalla chiusura immediata del menu desktop. Confronti/profilo/esiti rimangono supporting text statici; Account usa il Fade Through già integrato e le viste Tipologie conservano la transizione esistente pur appartenendo alle Impostazioni. Focus, dati e comandi indipendenti dalla fine degli effetti; reduced motion e copie inerti ereditati dai servizi. Cache v90/63 risorse, piano cloud §64. Test predisposti e prove visive/native/PWA ancora aperte.

**Correzione tecnica v89:** esposizione busy del coordinatore applicativo e sincronizzazione di Completa all'ingresso/cambio giornata e dopo ripristino dei controlli. Nessun parametro, effetto o contratto di focus/motion modificato. La disponibilità resta immediata e indipendente da Shared Axis X, animazioni o timer; conflitto, incertezza e divergenza conservano le guardie. Cache v89/61 risorse; piano cloud §63. Nuovi test scritti senza eseguirli, nessuna nuova verifica visiva dichiarata.

**Attivazione Inserimento cloud v88:** nessun nuovo profilo o parametro. Apertura contestuale e passaggi interni riusano le Shared Axis X approvate (§8.13–14, Flutter animations 2.0.11 al pin F); conferma di salvataggio/uscita e confronti riusano W-D (§8.11, pin W). Dati, ricevute, focus e annunci non attendono gli effetti. Errori/incertezza/conflitto non completano; modifiche residue mantengono l'editor. Fallback statico, interruzioni e reduced motion restano quelli dei servizi esistenti. Cache v88/61 risorse, contratto nel piano cloud §62. Nuovi test non eseguiti; prove browser/PWA, geometria mobile e accessibilità native restano aperte.

**Completamento Inserimento cloud v87:** riusa Editor → Completamento del §8.14, Flutter animations 2.0.11 al commit `bb97da8ec627466fdb45cdd36e2c0e35dee40e9e`, SharedAxisTransition/PageTransitionSwitcher (§5.1). Nessuna nuova durata, curva o distanza. Cattura solo dopo conferma/applicazione e pulizia selettiva; presentazione dopo rilascio del coordinatore, senza attendere l'effetto. Se restano modifiche, non si nasconde l'editor e non si avvia la transizione. Replay già applicato e risposte obsolete non ripetono focus/motion. Copie inerti, interruzioni, geometria mobile, fallback statico e reduced motion delegati al servizio esistente. Ritorno contestuale al calendario senza nuovo effetto. Cache v87/61 risorse; piano cloud §61. Comando iniziale cloud ancora bloccato; nuovi test scritti senza eseguirli, prove native/browser/PWA aperte.

**Scelta divergenza Inserimento v86:** confronto testuale nel dialogo W-D del §8.11, Material Web al pin `86a9ab8b346eb38c333f1fa81d870ef52587fc12`, senza modifiche alla coreografia, blur o parametri. Riepilogo statico esterno alle copie animate, annunci immediati e focus sul titolo stabile durante la scelta; ritorno al comando solo se ancora visibile e coerente nel contesto corrente. Nessun completamento cloud o nuovo effetto; Shared Axis X e reduced motion invariati. Cache v86/61 risorse, contratto nel piano cloud §60. Test scritti senza eseguirli; prove native/browser/PWA ancora aperte.

**Audit Inserimento v85:** guardia tecnica prima dell'invio e supporting text statico nel riepilogo esistente; nessun nuovo effetto o parametro. Shared Axis X, Fade Through, dialoghi W-D al pin esistente e reduced motion invariati. Il completamento cloud non è abilitato e non avvia transizioni. Cache v85/61 risorse; piano cloud §59. Risultati v84 comunicati: 527 test mirati/1379 complessivi. Nuovi test non eseguiti; prove browser/PWA e accessibilità native restano aperte.

**Riallineamento Inserimento v84:** confronto testuale nel dialogo W-D del §8.11, riusato al pin Material Web fissato senza cambiare coreografia o parametri. Collisioni mostrano il warning esistente, senza conferma applicabile. Focus dal comando al titolo stabile e ritorno solo se ancora coerente; nessun avvio di Shared Axis X o schermata Completamento. Stato/ricevute/letture non attendono animazioni; restano invariati motion approvati e reduced motion. Cache v84/61 risorse; contratto nel piano cloud §58, nuovi test non eseguiti. Prove native/browser/PWA ancora aperte.

**Recupero Inserimento v83:** riepilogo statico esterno a manualStepViewport, con live region unica e focus indipendente da animazioni. Verifica esito non avvia transizioni né attende la fine di effetti; Indietro/uscita usano il warning e la conferma generali W-D del §8.11 al pin Material Web già fissato. Nessuna variazione di durate, curve, Shared Axis X, Fade Through o reduced motion. Completamento cloud ancora bloccato; cache v83/61 risorse, contratto nel piano cloud §57 e nuovi test non eseguiti. Focus nativo, screen reader e PWA rimangono prove reali da svolgere dopo la futura attivazione del flusso.

**Collegamento tecnico Inserimento v82:** composizione del custode nel controller, senza comandi UI cloud nuovi né completamento cloud abilitato. Il percorso tecnico salva/replay applica i dati dopo ricevuta ma non passa alla schermata Completamento e non avvia effetti. Shared Axis X, conferme locali, focus e parametri esistenti invariati. Cache v82/61 risorse; contratto nel piano cloud §56, nuovi test scritti senza eseguirli. Le future UI di recupero richiedono un intervento distinto.

**Integrazione UI v81:** Crea calendario cloud riusa senza variazioni il prompt e la conferma del dialogo generale W-D (§8.11, Material Web al pin W già fissato). Esito incerto, ricevuta e rilettura sono supporting text statici con annunci immediati, senza effetti o nuove curve/durate. Nessuna apertura automatica del calendario; movimenti delle viste, editor, dialoghi e reduced motion rimangono invariati. Cache v81/60 risorse; contratto nel piano cloud §54. Nuovi test non eseguiti; verifiche native di focus, screen reader, smartphone/PWA e motion restano manuali a cura dell'utente.

**Aggiornamento tecnico v79:** ripristino della sessione ordinaria e supporting text statico in Account (piano cloud §49). Nessuna nuova animazione/curva/durata. Logout o cambio account in un'altra finestra sono un confine di sicurezza: i dialoghi del vecchio contesto vengono cancellati e ripuliti senza copie uscenti; le aperture/chiusure ordinarie mantengono W-D. Focus e annunci non attendono animazioni; gli altri profili e movimento ridotto restano invariati. Cache v79/58 risorse, nuovi test scritti senza eseguirli; prove reali browser/PWA ancora aperte.

**Correzione tecnica v78:** selezione del contesto calendario/ruolo prima della pubblicazione cloud (piano cloud §48). Nessuna nuova animazione, curva o durata; apertura Modifica e completamento riusano i percorsi approvati. Nessuna variazione al lifecycle delle sheet o alla gestione motion del focus. Cache v78/57 risorse, verifiche nuove non eseguite; prova reale di apertura ancora necessaria dopo distribuzione a cura dell'utente.

**Aggiornamento tecnico v77, da verificare:** Salva cloud del solo Modifica turno può ora raggiungere il completamento esclusivamente dopo ricevuta confermata e contesto corrente (piano cloud §47). Riusa senza variazioni il profilo Flutter Shared Axis X Editor → Completamento del §8.14; nessun nuovo parametro/coreografia. Conflitto, errore e incertezza restano stati immediati con supporting text; replay e conferme W-D esistenti, card fuori dalle copie motion. Se i campi sono cambiati durante l'attesa, conservare l'editor invece di nascondere la nuova bozza. Focus e risultato non attendono animazioni; movimento ridotto/fallback invariati. Cache v77/57 risorse, nuovi test non eseguiti; 416/1183 sono esiti v76 comunicati dall'utente, non prove visive o tecniche della v77.

**Aggiornamento tecnico v76:** scelta esplicita fra proposta preparata e campi divergenti in Modifica (piano cloud §46). Supporting text statico e conferme con dialogo W-D già approvato; card fuori dalle copie motion. Nessun nuovo effetto o parametro; focus e risultato indipendenti dalle animazioni, movimento ridotto invariato. Cache v76/57 risorse, test scritti ma non eseguiti. Salva cloud non abilitato.

**Aggiornamento tecnico v75:** audit di Modifica cloud (piano cloud §45). Conferma esplicita delle bozze cloud note con dialogo W-D esistente; supporting text immediato per proposta preparata diversa dai campi. Nessun nuovo profilo/parametro o modifica agli effetti approvati. Salva cloud ancora disabilitato per il percorso UI residuo; cache v75/57 risorse, test scritti ma non eseguiti dall'assistente.

**Aggiornamento tecnico v74:** riallineamento del conflitto certo di Modifica (piano cloud §44). Supporting text statico e confronto nel dialogo W-D già approvato; nessun nuovo effetto/parametro. La lettura non pubblica dati, la conferma prepara soltanto una nuova proposta non salvata. Focus e annunci non dipendono da animazioni; card fuori dalle copie motion. Salva cloud disabilitato, cache v74/57 risorse; verifiche nuove non eseguite dall'assistente.

**Aggiornamento tecnico v72:** stato/replay dell'esito cloud incerto in Modifica (piano cloud §43). Supporting text e live status immediati e statici, card fuori dalle copie motion; nessun nuovo effetto o parametro. Conferma di uscita riusa il dialogo esistente al profilo W-D approvato. Le animazioni già approvate e il movimento ridotto restano invariati. Cache v72/57 risorse; test scritti ma non eseguiti dall'assistente, verifiche reali ancora aperte. Salva cloud non abilitato.

**Aggiornamento tecnico v68:** correzione funzionale circoscritta del callback rifiutato (piano cloud §27), nuovo messaggio/codice immediati e nessuna modifica a motion, focus o parametri approvati. Cache v68, 55 risorse; verifiche automatiche/reali non eseguite dall'assistente.

**Aggiornamento tecnico v67:** diagnostica recupero del piano cloud §26, con dettagli HTML nativi e testo statico a codici. Nessuna nuova coreografia o parametro: focus e live region esistenti conservati, aggiornamento dei dettagli senza animazione o movimento del focus. Cache v67, 55 risorse. Verifiche automatiche/reali non eseguite dall'assistente.

**Aggiornamento tecnico v66:** conferma e indicazioni testuali della password nei soli flussi Crea account e recupero (piano cloud §25). Disclosure statica della modalità, supporting text/errori immediati e live region per categoria, nessuna nuova animazione o parametro; Fade Through Account e tutte le coreografie approvate invariati. Cache v66, 55 risorse. Verifiche automatiche e reali non eseguite dall'assistente per questa revisione.

**Aggiornamento tecnico v65:** invio PKCE consentito soltanto sull'origine cloud di sviluppo fissata nel piano cloud §24. Cache v65, 54 risorse; nessuna animazione, curva, durata o gestione motion modificata. I riferimenti sottostanti all'invio bloccato sono storici; resta bloccato sulle altre origini. Nessuna nuova verifica automatica o reale eseguita dall'assistente.

**Checkpoint applicativo attuale:** cache v63, 54 risorse (piano cloud §21), dopo il callback autonomo `/recovery/`. Navigazione nativa fra documenti, disclosure e feedback statici; nessuna nuova coreografia o variazione dei parametri. Il Fade Through Account/calendario resta invariato e l'invio email resta bloccato. Suite eseguita dall'utente: 1010/1010 superati, zero fallimenti, cancellazioni e test saltati. L'esito precedente 986/986 riguarda la preparazione UI v62; indicazioni delle fasi precedenti storiche. Le prove visive, browser/PWA e di accessibilità reale restano aperte.

## 1. Autorità e stato della Fase 9.9.4a

Material Motion è lo standard normativo di TURNI. Questo documento formalizza l'adozione di specifiche e implementazioni ufficiali, senza definire un sistema di movimento alternativo. Si applica retroattivamente agli effetti esistenti e a ogni nuova animazione, transizione, gesture o cambiamento di stato.

**Obbligatorio:** identificare il pattern/componente ufficiale, consultarne la specifica, recuperarne parametri e coreografia, implementarli fedelmente sul Web e verificarne la conformità. Non sostituire parametri disponibili con tentativi empirici. Se la specifica è incompleta, usare l'implementazione ufficiale più pertinente. Una soluzione personalizzata è proponibile solo se mancano riferimenti ufficiali adeguati, con motivazione e approvazione dell'utente.

Gerarchia: **M3/M3 Expressive → Material Motion System → implementazioni ufficiali Web/Android/Flutter → UX in Motion complementare → adattamenti Web necessari e dichiarati**. La gerarchia non autorizza a ricavare una ricetta ibrida: per ogni ricetta scegliere una generazione e un'implementazione completa. Una specifica superiore pertinente prevale; un'implementazione precedente può colmare un caso non definito completamente dalle fonti superiori, con motivazione esplicita.

Le sigle usate sono: **SPEC** (specifica ufficiale), **IMPL** (comportamento di un'implementazione ufficiale versionata), **WEB** (adattamento tecnico dichiarato), **DECISIONE** (scelta del prodotto non determinata dalla fonte, da approvare). Un default IMPL non è un obbligo universale di Material.

La prima versione 9.9.5 è superata dalla correzione **9.9.5a, chiusa** dopo approvazione visiva e validazione tecnica; il porting F-SA X al §8.3 resta invariato. Il Fade Through principale della **9.9.6** è approvato visivamente, con verifiche reali residue e chiusura complessiva sospesa (§8.5). Viste, capsule, tipografia (§8.6), Shared Axis X temporale (§8.7), fasi A–C (§8.8) e revisione visiva v39 (§8.9) hanno approvazione visiva positiva. La v39 è chiusa dopo verifica dei due test CSS predisposti. Il lavoro PWA, documentato nella sezione 9 del Design System, ha verifica positiva nell'uso normale. La navigazione tramite trascinamento nella sola griglia Mese (§8.10) ha approvazione manuale v40 per direzione, sensibilità e cambio mese. Le prove specifiche non confermate restano aperte. Cache corrente **v47**, 35 risorse dopo l'introduzione del confine di persistenza locale, documentata nel piano cloud §12. Restano aperte accessibilità, prestazioni e prove reali specifiche non confermate. Le tabelle precedenti registrano i rispettivi risultati storici.

## 2. Registro delle fonti effettivamente consultate

Consultazione: **20 dicembre 2026**. I commit sotto sono stati risolti tramite GitHub API e i file letti direttamente a quei commit. I contenuti indicizzati di `main` possono essere precedenti: i valori normativi sotto provengono dai riferimenti fissati, non dall'assunzione che una pagina indicizzata sia aggiornata.

| ID | Fonte ufficiale e versione | Disponibilità e uso |
| --- | --- | --- |
| M3 | [Motion overview](https://m3.material.io/styles/motion/overview), [Physics overview](https://m3.material.io/styles/motion/physics/overview), [Motion corrente](https://m3.material.io/styles/motion), [annuncio/theming Expressive del 20 maggio 2025](https://m3.material.io/blog/m3-expressive-motion-theming) | Overview reindirizzata a `overview/how-it-works`, resa diretta limitata a shell JavaScript; URL physics non recuperabile dal lettore. Testo indicizzato ufficiale disponibile su Motion e articolo. Non si dichiara letta integralmente la tabella interattiva delle specifiche |
| A | [MDC Android](https://github.com/material-components/material-components-android/tree/d925edbfdf673e5d4568e4754b831831b574e6cc), commit `d925edbfdf673e5d4568e4754b831831b574e6cc` del 14 dicembre 2026 | Letti `docs/theming/Motion.md`, `MaterialSharedAxis.java`, `FadeThroughProvider.java`, `SlideDistanceProvider.java`, `transition/res/values/dimens.xml`. Repository segnala maintenance mode. La pagina releases/latest indicava **1.14.0**; il commit analizzato è master, non viene spacciato per il tag 1.14.0 |
| W | [Material Web](https://github.com/material-components/material-web/tree/86a9ab8b346eb38c333f1fa81d870ef52587fc12), commit `86a9ab8b346eb38c333f1fa81d870ef52587fc12` del 17 dicembre 2026 | `package.json`: **2.5.0**. Letti sorgenti dialoghi, menu, ripple, easing e token `v0_192`. Versione del pacchetto, versione dei token e generazione del pattern sono dati distinti |
| F | [Flutter animations 2.0.11](https://github.com/flutter/packages/tree/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations), tag `animations-v2.0.11`, commit `bb97da8ec627466fdb45cdd36e2c0e35dee40e9e` | Riferimento riproducibile scelto per i quattro pattern tradizionali. Letti pubspec e sei file in `lib/src`: Shared Axis, Fade Through, Fade Scale, PageTransitionSwitcher, OpenContainer e relative configurazioni |
| F-current | [Flutter packages main](https://github.com/flutter/packages/tree/15bf17843ce64deaaec4801942a37a7a455fc73f/packages/animations), commit `15bf17843ce64deaaec4801942a37a7a455fc73f` del 20 dicembre 2026 | Pubspec dichiara **3.0.0**, SDK Flutter >=3.44.0, dipendenza material_ui. È stato confrontato, ma non viene dichiarato ultima release pubblicata né usato per alterare il profilo F. Le pagine indicizzate restituivano anche 2.2.0: non sono il pin adottato |
| FE | [Flutter 3.22.0](https://github.com/flutter/flutter/tree/5dcb86f68f239346676ceb1ed1ea385bd215fba1), commit `5dcb86f68f239346676ceb1ed1ea385bd215fba1` | Letti `material/motion.dart`, `bottom_sheet.dart`, `expansion_tile.dart`. Verifica delle curve legacy usate da F e confronto storico di gesture/espansione; non si presentano questi componenti come specifica Expressive attuale |
| C | [AndroidX Compose Material3](https://github.com/androidx/androidx/tree/9ca0b820a58815a9780e676aff48e9aa268174fa/compose/material3/material3), commit `9ca0b820a58815a9780e676aff48e9aa268174fa` del 20 dicembre 2026 | Letti `MotionScheme.kt`, `SheetDefaults.kt`, `tokens/ExpressiveMotionTokens.kt`, `tokens/StandardMotionTokens.kt`. I file token dichiarano **41.1.19**; è una versione del generatore/token, non della release Maven |
| CL | [Google Codelab Material Motion Android](https://codelabs.developers.google.com/codelabs/material-motion-android/) | Riferimento didattico ai quattro pattern tradizionali e alla loro selezione semantica; non fonte di token Expressive o di una versione di libreria attuale |
| UX | [UX in Motion Manifesto](https://medium.com/ux-in-motion/creating-usability-with-motion-the-ux-in-motion-manifesto-a87a4584ddc), 31 marzo 2017 | Riferimento complementare per continuità, relazioni e distinzione fra movimento diretto e autonomo; non determina numeri Material |

Percorsi relativi A: `lib/java/com/google/android/material/transition/`. Percorsi relativi W: `dialog/internal/animations.ts`, `dialog/internal/dialog.ts`, `menu/internal/menu.ts`, `ripple/internal/ripple.ts`, `internal/motion/animation.ts`, `tokens/versions/v0_192/_md-sys-motion.scss`, `_md-sys-state.scss`. Percorsi relativi FE: `packages/flutter/lib/src/material/`. Le costanti riportate hanno il pin della riga corrispondente; futuri aggiornamenti devono cambiare pin e tabella delle differenze insieme.

**Consultazione dell'incarico successivo alla 9.9.6:** allo stesso pin W letti anche `tabs/internal/tab.ts` (`ANIMATE_INDICATOR`, `getKeyframes`), `tabs/internal/_tab.scss` (origine geometrica e decorazione) e `tokens/versions/v0_192/_md-sys-typescale.scss`. Riletti il binding 250 ms/Emphasized approssimata W e le sequenze F-FT. FE `segmented_button.dart` consente di omettere la spunta con `showSelectedIcon`; non fornisce la capsula scorrevole qui approvata. Il nuovo profilo decorativo è un adattamento di prodotto, non la sostituzione semantica dei radio con Tabs né una migrazione ai Connected Button Groups Expressive.

Consultate anche le pagine ufficiali [Dialogs specs](https://m3.material.io/components/dialogs/specs), [Menus specs](https://m3.material.io/components/menus/specs), [Bottom sheets specs](https://m3.material.io/components/bottom-sheets/specs) e [State layers](https://m3.material.io/foundations/interaction/states/state-layers): il lettore restituisce soltanto la shell JavaScript. Per i numeri si usano quindi i sorgenti ufficiali versionati, dichiarando il limite. Per il ripple sono stati letti anche `ripple/internal/_ripple.scss` e `ripple-styles.scss` al pin W.

## 3. Generazioni: regole per non mescolare sistemi diversi

1. **Material Motion tradizionale, origine M2:** Container Transform, Shared Axis, Fade Through, Fade. F contiene ricette complete e curve denominate `legacy`; questo non rende i valori intercambiabili con Standard M3.
2. **M3 a curve/durate:** token Standard/Emphasized e durate discrete. A collega oggi alcuni pattern tradizionali al tema M3: ad esempio Shared Axis richiede `motionDurationLong1` ed Emphasized. È una variante ufficiale diversa da F, non un aggiornamento da applicare a metà della ricetta F.
3. **M3 Expressive / Motion Physics:** schemi Standard ed Expressive basati su molle, con ruoli spatial/effects e velocità fast/default/slow. Una molla non ha una durata costante indipendente da distanza, velocità iniziale e soglia di arresto. Non chiamare spring una cubic-bezier e non applicare una durata fissa sopra una molla per farla sembrare più veloce.

M3 conserva una distinzione tra trasformazioni spaziali e variazioni di proprietà. L'adozione di Expressive è ammessa. **DECISIONE aperta** rimane la scelta globale dello schema e dei componenti Expressive da migrare. La fondazione 9.9.4a non introdusse molle. Il successivo §8.8 porta sul Web il solo profilo Standard della sheet del giorno.

## 4. Token ufficiali e loro provenienza

### 4.1 Durate M3 a curve — W, token v0.192

| Famiglia | Valori 1 / 2 / 3 / 4 |
| --- | --- |
| Short | 50 / 100 / 150 / 200 ms |
| Medium | 250 / 300 / 350 / 400 ms |
| Long | 450 / 500 / 550 / 600 ms |
| Extra long | 700 / 800 / 900 / 1000 ms |

La famiglia non assegna da sola una durata al componente: usare il binding della sua implementazione. Il token locale TURNI chiamato `medium` vale oggi 200 ms: il nome non corrisponde alla famiglia ufficiale M3. Il precedente ingresso locale a 160 ms era fuori da questa scala. Il §8.11 ne completa la sostituzione con W-D.

### 4.2 Curve

| Nome | Valore | Fonte / generazione |
| --- | --- | --- |
| Legacy | `cubic-bezier(0.4, 0, 0.2, 1)` | FE `Easing.legacy`, usata da F; anche catalogata in W |
| Legacy Accelerate | `cubic-bezier(0.4, 0, 1, 1)` | FE, F uscita |
| Legacy Decelerate | `cubic-bezier(0, 0, 0.2, 1)` | FE, F entrata |
| Standard | `cubic-bezier(0.2, 0, 0, 1)` | W / M3 |
| Standard Accelerate | `cubic-bezier(0.3, 0, 1, 1)` | W / M3 |
| Standard Decelerate | `cubic-bezier(0, 0, 0, 1)` | W / M3 |
| Emphasized Accelerate | `cubic-bezier(0.3, 0, 0.8, 0.15)` | W / M3 |
| Emphasized Decelerate | `cubic-bezier(0.05, 0.7, 0.1, 1)` | W / M3 |
| Linear | `linear` | W / FE |
| Emphasized, percorso esatto | `M 0,0 C 0.05,0 0.133333,0.06 0.166666,0.4 C 0.208333,0.82 0.25,1 1,1` | A, `motionEasingEmphasizedInterpolator` |
| Emphasized, approssimazione Web | `cubic-bezier(0.3, 0, 0, 1)` | W `EASING.EMPHASIZED`, dichiarata approssimata dal sorgente |

Non sostituire Legacy con Standard perché sembrano simili. L'approssimazione Emphasized di W può essere adottata come scelta di quell'implementazione ufficiale; non va chiamata rappresentazione esatta del percorso A. Nella 9.9.4a i token non furono modificati; la 9.9.5a introduce soltanto quelli necessari al porting F-SA X.

### 4.3 Motion Physics — C, token 41.1.19

Ogni coppia è **damping ratio / stiffness**. `MotionScheme.kt` li passa a `spring()` con i relativi nomi; non sono millisecondi.

| Ruolo | Standard | Expressive |
| --- | --- | --- |
| Fast spatial | 0.9 / 1400 | 0.6 / 800 |
| Default spatial | 0.9 / 700 | 0.8 / 380 |
| Slow spatial | 0.9 / 300 | 0.8 / 200 |
| Fast effects | 1 / 3800 | 1 / 3800 |
| Default effects | 1 / 1600 | 1 / 1600 |
| Slow effects | 1 / 800 | 1 / 800 |

Spatial riguarda posizione, dimensione, forma e orientamento; effects riguarda proprietà come colore/opacità, senza overshoot. Velocità iniziale e target derivano dall'interazione. La tabella richiede il binding del componente e il relativo solver prima di implementare una molla. Il §8.8 fissa questi elementi per la sola sheet del giorno.

## 5. Catalogo e ricette ufficiali

### 5.1 Shared Axis X/Y/Z — profilo F-SA

**IMPL scelta per la proposta dell'editor:** F, `SharedAxisTransition`, `_EnterTransition`, `_ExitTransition`, `_FlippedCurveTween`; durata del contenitore `PageTransitionSwitcher` **300 ms**. Il widget di transizione non impone da solo tale durata: il valore appartiene alla composizione ufficiale scelta.

| Proprietà | Ingresso | Uscita |
| --- | --- | --- |
| X, avanti | +30 → 0 unità logiche | 0 → −30 |
| X, indietro | −30 → 0 | 0 → +30 |
| Y | Stessa ricetta sull'asse verticale | Segni coerenti col livello/direzione |
| Z, avanti | Scala 0.80 → 1 | Scala 1 → 1.10 |
| Z, ritorno | Scala 1.10 → 1 | Scala 1 → 0.80 |
| Interpolazione spaziale | Legacy, per tutta la durata | Legacy, per tutta la durata |
| Opacità | 0 fino al 30%, poi 0 → 1 con Legacy Decelerate | 1 → 0 nei primi 30% con Legacy Accelerate, poi 0 |

Timeline a 300 ms: uscente **0–90 ms**; entrante **90–300 ms**. Nessuna sovrapposizione delle opacità non nulle. Le due traiettorie spaziali proseguono sull'intera durata, anche nella parte invisibile. Il codice di F usa un riempimento di superficie (`fillColor`/`ColoredBox`) e cambia la sovrapposizione push/pop: il contenitore non deve mostrare accidentalmente il contenuto sottostante attraverso le superfici. Il ritorno va derivato dalle builder ufficiali, non dal semplice reverse indiscriminato di tutte le animazioni.

Definizione temporale per l'avanti, con `t` lineare 0…1: `x_out = −d·L(t)`, `x_in = d·(1−L(t))`; `alpha_out = 1−A(clamp(t/0.3))`; `alpha_in = D(clamp((t−0.3)/0.7))`. `L`, `A`, `D` sono rispettivamente Legacy, Legacy Accelerate e Legacy Decelerate. Le formule rendono esplicita la composizione `CurveTween.chain(Interval(...))` della fonte.

**Confronto A, da non mescolare:** `MaterialSharedAxis` associa `SlideDistanceProvider` e `FadeThroughProvider`; distanza risorsa 30 dp; soglia di fade **0.35**; durata da `motionDurationLong1`, curva da Emphasized. Nel tema M3 descritto da A Long1 vale 450 ms, ma tema e configurazione possono sovrascriverlo. La soglia 0.35 è riferita al progresso interpolato dell'animator, non autorizza a fissare la dissolvenza a 157.5 ms lineari. Questa è una diversa composizione ufficiale.

**Motivo della scelta F:** caso di sostituzione di contenuto come `PageTransitionSwitcher`, timeline esplicita e curve rappresentabili direttamente con CSS/WAAPI. Non è stato individuato un equivalente Shared Axis completo nel Material Web esaminato. Si adotta integralmente il profilo tradizionale F per questo caso non completamente coperto dalle pagine M3 recuperabili; non si presenta come nuova Shared Axis Expressive e non si importano in esso soglia Android o curve Standard M3.

### 5.2 Fade Through — profilo F-FT

F, `FadeThroughTransition`, `_ZoomedFadeIn`, `_FadeOut`, con `PageTransitionSwitcher`: **300 ms**. Uscente opacità 1 → 0 su 0–30% con `(0.4,0,1,1)`; entrante opacità 0 e scala 0.92 mantenute fino al 30%, poi opacità 0 → 1 e scala 0.92 → 1 su 30–100% con `(0,0,0.2,1)`. Nessuna traslazione. Il fondo è una superficie piena. Fonte F: `fade_through_transition.dart`, sequenze con pesi 6/20 e 14/20. Non sostituire questa ricetta con due fade simultanei.

### 5.3 Container Transform — profilo F-CT

F, `OpenContainer`/`_OpenContainerRoute`: default **300 ms**, `ContainerTransitionType.fade`, geometria, forma ed elevazione interpolate con `Curves.fastOutSlowIn`. Contenuto chiuso resta opaco; contenuto aperto resta a 0 fino al 20%, sfuma 0 → 1 su 20–40%, poi resta a 1. Variante ufficiale `fadeThrough`: chiuso sfuma 1 → 0 su 0–20%; aperto sfuma 0 → 1 su 20–100%. Queste sequenze di contenuto/colore sono valutate sull'animazione temporale; lo scrim d'ingresso raggiunge `black54` al 20% del progresso già interpolato `curvedAnimation`, quindi non si deve convertirne la soglia direttamente in 60 ms. Colore del contenitore, sagoma e geometria hanno proprie sequenze nel sorgente, da riprodurre insieme. Sorgente: `open_container.dart`, costruzione e transizioni di `_OpenContainerRoute`.

Il percorso dipende dalle rettangolazioni reali di origine/destinazione: nessuna distanza fissa universale. Il ritorno gestisce l'interruzione e la curva inversa nel sorgente. A offre un'altra implementazione con soglie dipendenti da direzione/path motion: non importarne singole soglie dentro F-CT. La scelta del componente TURNI di origine/destinazione resta da approvare.

### 5.4 Fade / scala — profilo F-F

F, `FadeScaleTransitionConfiguration`: **150 ms ingresso / 75 ms uscita**. `FadeScaleTransition`: ingresso scala 0.80 → 1 con Legacy Decelerate; opacità 0 → 1 su 0–30% dell'ingresso; uscita solo opacità 1 → 0. Un FadeTransition generico che modifica soltanto opacity non equivale automaticamente al pattern Material Fade. La scala da sola è una proprietà, non una ricetta universale. Non usare F-F come sostituto del dialogo M3 Web se la fonte di quel componente è pertinente.

### 5.5 Dialoghi — profilo W-D

W, `dialog/internal/animations.ts`, `DIALOG_DEFAULT_OPEN_ANIMATION` / `DIALOG_DEFAULT_CLOSE_ANIMATION`:

| Traccia | Apertura | Chiusura |
| --- | --- | --- |
| Superficie dialogo | Y −50 → 0 px, 500 ms, Emphasized W | Y 0 → −50 px, 150 ms, Emphasized Accelerate |
| Scrim | Opacità 0 → 0.32, 500 ms lineari | 0.32 → 0, 150 ms lineari |
| Contenitore | Opacità 0 → 1, 50 ms; altezza 35% → 100%, 500 ms Emphasized W | Altezza 100% → 35%, 150 ms; opacità 1 → 0 negli ultimi 50 ms, dopo 100 ms |
| Titolo e contenuto | Opacità 0 fino a 50 ms, poi → 1 entro 250 ms, lineare | Opacità → 0 in 100 ms |
| Azioni | Opacità 0 fino a 150 ms, poi → 1 entro 300 ms, lineare | Opacità → 0 in 100 ms |

La fonte distingue esplicitamente la specifica descrittiva (crescita da 0%) dal suo adattamento Web (da 35% per evitare testi visibili fuori dal contenitore). Questa differenza va mantenuta etichettata **IMPL/WEB**. `dialog.ts` annulla gli effetti precedenti, cattura i rifiuti intenzionali e offre `quick`. Il porting autorizzato nell'incarico Dialoghi e menu è implementato al §8.11, con risultati e focus gestiti dal servizio esistente.

### 5.6 Menu — profilo W-M

W `menu/internal/menu.ts`: apertura **500 ms**, altezza misurata 0 → finale con Emphasized W; fade superficie 50 ms; ogni voce sfuma in 250 ms, con ritardo `i·(500−250)/N` e ordine coerente con apertura alto/basso. Chiusura **150 ms**, altezza fino al 35% con Emphasized Accelerate; superficie sfuma su 100–150 ms; voci sfumano per 50 ms con ritardo `50+i·(150−50−50)/N`. Il sorgente coordina anche la compensazione della posizione e l'annullamento tramite animation signal. Con N=0 non si devono inventare divisioni/ritardi: seguire i rami effettivi della fonte.

Non ridurre il menu a una scala uniforme soltanto perché Scale & Fade è un nome comodo. Se un'implementazione conforme anima height, l'ottimizzazione Web non può cancellare la coreografia: valutare un porting equivalente di maschera/ritaglio, documentando le differenze.

### 5.7 Bottom Sheet, drag e rilascio

**Riferimento M3** fissato in C, `BottomSheet.kt`, `ModalBottomSheet.kt` e `SheetDefaults.kt`. Stati/ancore Hidden, PartiallyExpanded ed Expanded quando abilitati, trascinamento ancorato e coordinamento con scroll annidato. Le soglie 56 dp e 125 dp/s riguardano il drag, tuttora futuro. Il binding concreto letto nel nuovo incarico A–C collega show a `defaultSpatialSpec<Float>()`, hide a `fastEffectsSpec<Float>()` e scrim a `DefaultEffects`. Il §8.8 porta soltanto apertura/chiusura programmatiche, schema Standard, solver e durata ufficiali, due posizioni coerenti con la sheet già presente.

**Confronto storico, non profilo M3 scelto:** FE 3.22.0 `BottomSheet`: ingresso 250 ms, uscita 200 ms, fling verso il basso oltre 700 unità logiche/s, soglia del controller 0.5; durante drag la posizione segue il gesto e al rilascio riprende la curva. Questi numeri non vanno combinati con soglie C o molle Expressive. Livelli effettivi, maniglia e permesso di dismiss in TURNI sono decisioni da approvare, non prescritti globalmente da Material.

### 5.8 State Layer, touch feedback e ripple

W token `_md-sys-state.scss`: hover **0.08**, focus **0.12**, pressed **0.12**, dragged **0.16**. Sono opacità del livello, non durate né opacità dell'intero controllo; verificare i binding del singolo componente e del tema. Selezionato, premuto, focus e disabilitato rimangono stati distinti.

W `ripple/internal/ripple.ts`: crescita **450 ms** con Standard; permanenza minima della pressione **225 ms**; avvio touch differito **150 ms** per distinguere lo scroll; origine geometrica iniziale 0.2 della dimensione massima, padding 10 px, bordo morbido minimo 75 px e rapporto 0.35. La geometria finale dipende dal controllo e dal punto di pressione. W `ripple/internal/_ripple.scss` aggiunge fade d'ingresso pressed **105 ms**, fade di rilascio **375 ms** e transizione hover **15 ms**, lineari. Sono tracce distinte, da coordinare con il minimo di pressione e l'annullamento del JS, non da sommare indiscriminatamente. Questi valori appartengono a questa implementazione del ripple, non a ogni feedback. Il completamento del ripple non ritarda l'azione.

## 6. Catalogo di classificazione delle interazioni

| Voce richiesta | Classificazione e riferimento |
| --- | --- |
| Shared Axis X/Y/Z | Pattern ufficiale, F-SA; variante A distinta |
| Fade Through | Pattern ufficiale, F-FT |
| Container Transform | Pattern ufficiale, F-CT; implementazione A distinta |
| Fade | Pattern ufficiale F-F; opacity da sola è una primitiva |
| Scale | Proprietà usata da F-SA Z/F-FT/F-F, non pattern universale autonomo |
| Transizioni tra pagine | Categoria: F-SA per relazione spaziale, F-FT per destinazioni indipendenti; non esiste una durata unica per tutte le pagine |
| Navigazione gerarchica | Categoria semantica adatta a Shared Axis; ancoraggio e gerarchia vanno dichiarati |
| Destinazioni principali | F-FT documenta il caso della navigazione inferiore; non animare automaticamente tutta la barra |
| Dialoghi | Componente ufficiale, W-D |
| Menu | Componente ufficiale, W-M |
| Bottom Sheet | Componente ufficiale M3, C; apertura/chiusura Web della sheet del giorno al §8.8, drag e rilascio gestuale futuri |
| Gesture | Categoria di input; usare contratto del componente, non una ricetta cinetica globale |
| Swipe | Gesto dipendente dal componente/asse, non sinonimo di Shared Axis né di dismiss |
| Drag | Manipolazione diretta; riferimento sheet C quando pertinente |
| Manipolazione diretta | Posizione guidata dall'input; non applicare un easing temporale fra puntatore e oggetto |
| Espansione/contrazione superfici | Comportamento di componente: W-M/W-D/sheet; FE ExpansionTile è confronto storico (200 ms), non un token universale |
| Cambiamenti di stato | Token/componenti M3 W e ruoli effects C; il cambio semantico resta immediato |
| Feedback al tocco | State Layer e ripple del componente, W |
| State Layer | Meccanismo ufficiale di rappresentazione degli stati, W |
| Ripple | Implementazione ufficiale W, distinto da una semplice ombra premuta |
| Motion Physics | Sistema ufficiale M3 Expressive, C/M3; non un singolo pattern |
| Animated Layout Reflow | Tecnica generale; FLIP non è un pattern Material ufficiale. Nessuna coreografia completa universale recuperata |
| Semantic Zoom | Termine generale, non uno dei quattro pattern Material Motion tradizionali; eventuale mapping a Shared Axis Z va motivato, non dichiarato equivalente normativo |

## 7. Matrice normativa delle interazioni di TURNI

La matrice stabilisce il riferimento da cui derivare le implementazioni, senza autorizzarle in questa fase. I profili F proposti non sostituiscono componenti M3 specifici quando questi ultimi sono pertinenti. **DA COMPLETARE** significa che il dato non è determinato dalle fonti qui recuperate: niente implementazione empirica per colmare il vuoto.

| Interazione effettiva/futura | Pattern e fonte | Parametri di riferimento | Comportamento e adattamento Web |
| --- | --- | --- | --- |
| Giorni nell'inserimento | F-SA, 9.9.5a chiusa, §8.3–8.4 | 300 ms, 30 CSS px, tre curve Legacy, soglia temporale 0.3 | Coppia coordinata, dati subito aggiornati; adattamenti Web documentati; approvazione visiva e validazione tecnica registrate |
| Navigazione principale | F-FT, approvato visivamente; verifiche reali residue §8.5 | 300 ms, fade 30/70, scala ingresso 0.92 | Solo le tre sezioni principali; navigazione, focus applicativo e protezioni della bozza preservati |
| Viste mese/settimana/elenco | F-FT, sostituzione di modalità alternative sullo stesso livello (§8.6) | 300 ms, fade 30/70, scala ingresso 0.92 | Scelta di prodotto approvata; data-ancora conservata, senza introdurre gerarchia/zoom. Shared Axis Z rimane un'opzione futura solo per livelli gerarchici progettati |
| Gruppi Tema/Vista | Movimento W Tabs applicato a capsula decorativa, adattamento di prodotto approvato (§8.6) | 250 ms, Emphasized approssimata W; translate/scaleX misurati | Radio nativi e selezione immediata; nessuna transizione globale del tema né estensione agli altri controlli |
| Mesi precedenti/successivi in Mese/Elenco | F-SA X, implementato §8.7, verifica visiva aperta | 300 ms, 30 CSS px, curve Legacy e fade 90/210 ms | Direzione coerente, regole della data e focus preservati; dati immediati |
| Settimane precedenti/successive | F-SA X, implementato §8.7, verifica visiva aperta | Stesso profilo completo | Passo di sette giorni; ultimo periodo accettato, senza code o nuovi gesti |
| Dettaglio del turno/giorno | Sheet C su telefono, porting §8.8; F-CT come futura trasformazione dalla cella | Standard show 0.9/700, hide 1/3800, scrim 1/1600; F-CT 300 ms per l'eventuale incarico dedicato | Sheet programmatica approvata nell'incarico A–C. Una trasformazione dalla cella richiede una nuova approvazione |
| Selezione calendari attuale | Catalogo nelle Impostazioni, non menu/dialogo inventato | Nessun nuovo effetto prescritto | Preservare focus, nome e attivazione; eventuale futuro selettore modale usa il contratto del suo componente |
| Futuro selettore a menu | W-M | Timeline ufficiale 500/150 ms | Ancoraggio, ordine delle voci e tastiera del menu; non esiste attualmente questo controllo |
| Dialoghi e ICS | W-D, implementato §8.11, approvazione visiva v41 registrata, prove specifiche aperte | Tracce multiple §5.5 | Porting superficie/contenuto/scrim, chiusura nativa immediata e copia uscente inerte, tinta approvata conservata |
| Menu azioni | W-M desktop, implementato §8.11, approvazione visiva v41 registrata, prove specifiche aperte | Timeline 500/150 ms, voci scaglionate | La variante mobile delle azioni calendario segue la sheet C, con passaggio applicativo immediato |
| Bottom Sheet e gesture di chiusura | C | Ancore/stato, soglie 56 dp e 125 dp/s; token/rilascio da fissare | Pointer Events, cattura/cancellazione e scroll annidato; conversione unità e policy di dismiss da approvare |
| Espansione riepiloghi | Componente espandibile; nessuna ricetta M3 universale recuperata per `<details>` | DA COMPLETARE | Conservare comportamento nativo immediato; identificare implementazione pertinente prima di aggiungere movimento |
| Gestione tipologie | Stati M3 W; eventuale reflow è tecnica generale | State Layer ufficiali dove pertinenti; reflow DA COMPLETARE | Nomi e focus non dipendono da effetti; FLIP richiede motivazione e approvazione se privo di riferimento adeguato |
| Feedback operazioni | Componente effettivamente usato: dialogo W-D o messaggio accessibile statico | Parametri del componente, nessuna durata di successo universale | Non introdurre toast/snackbar senza incarico; salvataggio e annuncio indipendenti dalla fine degli effetti |
| Selezione, pressione e focus | W State Layer/ripple e componente specifico | Opacità 0.08/0.12/0.12/0.16; ripple solo con ricetta completa | Stato HTML/ARIA immediato; feedback visivo non esclusivamente cromatico |
| Barra di avanzamento | Componente progress pertinente da fissare | Attuali 200 ms sono stato locale; binding ufficiale DA COMPLETARE | Conservare rendering corrente finché il profilo progress non è approvato; non usare il tempo della barra per un'operazione |
| Funzionalità future | Prima componente/pattern M3, poi implementazione ufficiale | Solo parametri tracciabili al pin scelto | Se manca riferimento adeguato, proporre soluzione motivata e ottenere approvazione; fallback statico nel frattempo |

## 8. Correzione della Fase 9.9.5

### 8.1 Divergenze storiche della 9.9.5, sostituite dalla 9.9.5a

| Aspetto | TURNI 9.9.5 non approvata | Profilo F-SA scelto | Conseguenza plausibile, non misura prestazionale |
| --- | --- | --- | --- |
| Durata | 200 ms | 300 ms del PageTransitionSwitcher | Percezione abbreviata del passaggio |
| Distanza | 16 px | 30 unità logiche | Segnale spaziale ridotto |
| Spazio | Standard M3 | Legacy del pattern F | Profilo di velocità diverso |
| Opacità | Due fade simultanei su tutta la durata con la stessa curva | Uscita 0–30%, ingresso 30–100%, curve distinte | Sovrapposizione dei testi e possibile effetto di tremolio |
| Sovrapposizione/superficie | Copia trasparente sopra contenuto reale | Riempimento e ordine push/pop della fonte | Possibile trasparenza impropria fra contenuti |
| Interruzione | Cancella e riparte dallo stato stabile precedente | F mantiene controller/identità delle transizioni, può avere più uscenti | Il reset può introdurre una discontinuità visiva; non è dimostrato che spieghi da solo l'esito |
| Focus e viewport | L'effetto viene interrotto per input/resize/scroll | Dipende dal ciclo di vita della piattaforma | Adattamento di accessibilità, non parametro ufficiale della coreografia |

Non è stata eseguita profilazione: non si attribuiscono scatti a GPU, frame persi o costo del clone senza misure. L'esito insoddisfacente è riportato dall'utente; il confronto statico individua divergenze reali, non una diagnosi prestazionale definitiva.

### 8.2 Configurazione unica approvata progettualmente per la 9.9.5a

Adottare **integralmente F-SA X di animations 2.0.11 + PageTransitionSwitcher**, non una serie di alternative: 300 ms; distanza logica 30; Legacy per traslazione; Legacy Accelerate per il fade uscente 0–90 ms; Legacy Decelerate per quello entrante 90–300 ms. Entrata e uscita condividono un'unica origine temporale. Avanti/indietro mantengono le direzioni del profilo; lo stacking e il fondo seguono la semantica push/pop della fonte.

**WEB:** mappare l'unità logica Flutter a **1 CSS px**, quindi 30 CSS px, senza moltiplicare per `devicePixelRatio`. Sono unità logiche di piattaforme diverse, non una pretesa equivalenza fisica. È l'adattamento proposto da approvare insieme al porting.

WAAPI deve usare tracce separate: traslazione su 300 ms, opacity uscente su 90 ms e opacity entrante su 210 ms dopo 90 ms. Non applicare un easing globale che sposti anche le soglie di opacity. La proprietà finale dell'uscente deve restare invisibile fino alla rimozione; evitare che il termine anticipato della sua traccia lo faccia ricomparire. I numeri 90/210 derivano dalla timeline ufficiale, non da tuning.

**Interruzione WEB necessaria:** TURNI richiede un solo uscente inerte e nessuna coda interattiva, mentre F consente più uscenti. Conservare ultima navigazione valida e stato immediato; acquisire, ove tecnicamente possibile, i valori visivi correnti prima di sostituire l'effetto, senza riportare prima l'entrante a opacity 1/transform 0. Rendere esplicito il comportamento sulle pressioni ripetute prima di codificarlo. Questa differenza di gestione è un adattamento tecnico da approvare, non una caratteristica attribuita a Flutter. Non modificare la durata canonica per mascherare interruzioni.

Restano obbligatori: rendering sincrono una volta, validazione prima dell'effetto, focus/annunci indipendenti, header e azioni stabili, copie inerti senza ID/name/regioni live, pulizia dei listener e rifiuti WAAPI. Movimento ridotto o API assenti danno subito lo stato finale senza fade o spostamenti.

### 8.3 Porting effettivamente implementato — Fase 9.9.5a

**Stato:** implementato, approvato visivamente dall'utente e validato tecnicamente; fase chiusa, vedere §8.4. Il riferimento rimane esclusivamente F, commit `bb97da8ec627466fdb45cdd36e2c0e35dee40e9e`. Sono stati riletti direttamente `shared_axis_transition.dart` e `page_transition_switcher.dart`, incluse le builder di ritorno e l'inserimento sopra/sotto dell'entry corrente.

| Parametro implementato | Token CSS | Origine nel riferimento F |
| --- | --- | --- |
| 300 ms | `--motion-duration-shared-axis` | Default `PageTransitionSwitcher.duration` |
| 30 CSS px | `--motion-distance-shared-axis` | `Offset(±30.0, 0)` di `_EnterTransition` / `_ExitTransition`; unità adattata al Web |
| Legacy `(0.4,0,0.2,1)` | `--motion-easing-legacy` | `Easing.legacy` delle due traslazioni |
| Legacy Accelerate `(0.4,0,1,1)` | `--motion-easing-legacy-accelerate` | `_FlippedCurveTween` del fade uscente |
| Legacy Decelerate `(0,0,0.2,1)` | `--motion-easing-legacy-decelerate` | `CurveTween` del fade entrante |
| Soglia temporale 0.3 | `--motion-shared-axis-fade-threshold` | `Interval(0,0.3)` e `Interval(0.3,1)` |
| Opacità 0 / 1 | Token opacity esistenti | Estremi dei due fade del pattern |

`src/services/motion.js` legge questi token, esegue il render sincrono e avvia quattro tracce WAAPI con la **stessa `document.timeline.currentTime` assegnata a `startTime`**. Le due traslazioni durano 300 ms. La copia uscente sfuma per 90 ms e resta a zero fino alla rimozione; il contenuto entrante rimane a zero nei primi 90 ms, poi sfuma per 210 ms. L'easing è applicato localmente alla relativa traccia, non all'intera timeline delle opacità. I fill temporanei `both` mantengono gli estremi prima/dopo le fasi e vengono sempre cancellati, senza `commitStyles()` o stili inline motion residui.

**Corrispondenza delle superfici:** nel riferimento `_ExitTransition` pone `ColoredBox` fuori dal figlio traslato ma dentro `FadeTransition`. Il porting quindi trasla il body della copia, ma sfuma l'intera copia, con riempimento fermo `var(--surface)`. Tale colore è il ruolo già usato dalla scheda dell'editor: è il mapping Web del parametro `fillColor`, non un nuovo colore. In avanti il contenuto reale nuovo è sopra la copia; indietro sta sotto, come `PageTransitionSwitcher._addEntryForNewChild` con `reverse: true`. Le builder Flutter di ritorno usano `_ExitTransition(reverse: true)` e `_EnterTransition(reverse: true)`: cambiano direzione e stacking, mantenendo le fasi locali 0–0.3 / 0.3–1. Non viene usato `animation.reverse()` sulle tracce dell'avanti.

**Adattamento Web delle interruzioni:** prima di cancellare l'effetto si leggono transform/opacità della superficie visibile. Se è ancora visibile la copia uscente della transizione precedente, viene copiata quella; altrimenti viene acquisito il contenuto reale entrante. La nuova uscita parte da posizione e opacità campionate, verso il target canonico della nuova direzione. La precedente copia eventualmente annidata viene eliminata dalla nuova copia: non si accumula una storia di layer. Le transizioni normali seguono esattamente il profilo F-SA; il retarget interrompe la traiettoria precedente e non garantisce continuità della velocità. È una differenza tecnica esplicita rispetto ai controller multipli di Flutter, necessaria al contratto TURNI di una sola superficie uscente e nessuna coda. Non vengono modificati durata, soglia o curve per mascherarla.

Rendering e ultima giornata valida restano immediati e indipendenti da animazioni e copie. `manual.js` conserva l'integrazione precedente, senza modifiche in questa correzione. Restano annullamento alla chiusura/reset, protezione delle callback, pulizia delle promesse rifiutate, movimento ridotto anche durante l'effetto, gestione di focus/input/viewport e fallback statico. Se la timeline non è disponibile il render è già stato applicato e si rimuove l'effetto.

Non sono stati variati dialoghi, avanzamento, gesti, navigazione principale o calendario. CSS/JS già presenti nel precache vengono ricaricati con **`turni-gloria-v32`**; l'elenco resta di 29 risorse. Il test del Service Worker, compresa l'aspettativa di versione e completezza del grafo delle risorse, è passato nella validazione conclusiva.

**Limiti residui:** l'utente ha approvato l'aspetto e la gradevolezza delle transizioni; non sono documentati modello/dispositivo/browser o misure di frame, quindi non si deducono prestazioni garantite su ogni piattaforma. In navigazioni molto rapide il contenuto può essere nella fase iniziale invisibile prevista dal pattern; data e comandi restano immediati. La validazione automatica controlla il coordinamento con oggetti DOM/WAAPI di prova, non il motore di rendering reale, una sessione con screen reader o una tastiera fisica/virtuale. Questi limiti restano espliciti e non vengono convertiti in verifiche eseguite.

**Procedura manuale sintetica:** con dati di prova e v32 attiva, (1) Avanti/Indietro: direzioni opposte, fade separati, nessun tremolio/flash dell'uscente; (2) pressioni rapide alternate: ultimo giorno corretto, nessuna coda/copia residua; (3) aggiungere una bozza e tornare su giorni con turni salvati: dati e validazione invariati; (4) movimento ridotto anche attivato durante l'effetto: stato finale immediato; (5) smartphone piccolo, temi chiaro/scuro e tastiera aperta: data/azioni stabili, campi raggiungibili, niente overflow orizzontale. Valutare fedeltà e regressioni senza confrontare varianti arbitrarie. Attendere approvazione prima della 9.9.6.

### 8.4 Chiusura della Fase 9.9.5a — validazione conclusiva

**Esito: positivo, fase chiusa.** L'utente ha dichiarato: «Le transizioni risultano coerenti e gradevoli. L'implementazione visiva è approvata». Ha quindi autorizzato espressamente la suite automatica e la validazione tecnica, in deroga al precedente vincolo di sole prove manuali per questo incarico conclusivo.

| Verifica effettivamente eseguita | Risultato |
| --- | --- |
| Suite esistente prima dei nuovi casi motion | 417 test superati, 0 falliti, 0 saltati |
| Suite completa finale, inclusi i nuovi test motion | **447 superati, 0 falliti, 0 cancellati, 0 saltati**, codice di uscita 0 |
| Nuovi casi `tests/motion.test.mjs` | 30 casi, inclusi nella suite finale |
| Sintassi JS/MJS | 46 file controllati con `node --check`, 0 errori |
| Diff e terminatori | `git -c core.safecrlf=false -c core.whitespace=cr-at-eol diff --check`: passato dopo rimozione di una riga vuota a fine `styles/dialog.css` |
| Service Worker | v32 e 29 risorse; test di precache, import transitivi, risposte offline e ciclo di aggiornamento superati |
| Parametri approvati | 300 ms, 30 CSS px, Legacy e due fade locali 90/210 ms: invariati |

Comandi della suite finale: `node --test --test-reporter=spec tests/*.test.mjs`. Durata osservata della suite finale circa 35,6 secondi; non è una misura della fluidità dell'app.

**Copertura motion:** quattro tracce con origine temporale comune nei due versi; direzioni e fasi/easing ufficiali; 50 navigazioni alternate e ultimo stato immediato; campionamento dell'uscente o dell'entrante durante retarget; assenza di copie annidate; cancellazione idempotente; callback precedenti inoffensive; pulizia dopo completamento e dopo errore parziale WAAPI; regioni indipendenti; copia inerte senza ID/name/form/annunci duplicati; focus conservato; riduzione del movimento iniziale e attivata durante l'effetto; fallback per API/token/timeline mancanti o controllo già focalizzato; chiusura per pagina/viewport/input e regione nascosta; propagazione degli errori del render applicativo.

**Regressioni funzionali:** nessuna rilevata nei casi coperti dalla suite completa, che comprende editor/bozze, validazione, conflitti, dialoghi/focus, calendario, tipologie, esportazione ICS, backup/ripristino e servizi di persistenza con gli ambienti di prova previsti dal repository. Il passaggio dei test IndexedDB simulati non dimostra proprietà di concorrenza del database reale. Nessuna nuova prova browser/dispositivo è stata attribuita all'agente; la conferma visiva proviene dall'utente.

Durante questa validazione non è stato modificato il codice applicativo né alcun parametro estetico. Sono stati aggiunti test, aggiornati i documenti e rimossa soltanto una riga vuota finale del CSS dialoghi. Nessun server/browser è stato avviato, nessuna dipendenza aggiunta, nessun branch/commit/push eseguito. Le modifiche locali precedenti restano preservate. La cache non richiede un nuovo incremento perché i byte significativi e il comportamento delle risorse distribuite rimangono invariati; la sola riga finale rimossa non incide sul CSS.

**Stato successivo:** 9.9.5a chiusa con approvazione visiva e validazione tecnica positiva. Restano documentati gli adattamenti Web al §8.3 e i limiti delle prove; non autorizzano cambiamenti di coreografia. La Fase 9.9.6 resta in attesa di approvazione separata. Le verifiche residue di altre fasi non vengono dichiarate concluse da questo esito.

### 8.5 Fase 9.9.6 — Fade Through fra destinazioni principali

**Stato (20 dicembre 2026, aggiornato dopo l'approvazione):** implementazione tecnica completata e **Fade Through fra Calendario, Tipologie e Impostazioni approvato visivamente dall'utente**. I 478 test della validazione precedente restano registrati sotto. L'approvazione visiva non certifica singolarmente tutte le prove manuali elencate: restano senza esito documentato screen reader, contrasto/viewport/dispositivi, PWA installata e aggiornamento reale, tastiera mobile, scroll e movimento ridotto dinamico. La **chiusura complessiva della 9.9.6 non è formalizzata** finché questi controlli non sono confermati. La 9.9.5a resta chiusa e invariata. Il successivo intervento circoscritto su tipografia, capsule e viste è stato autorizzato esplicitamente; non deriva dalla chiusura implicita di questa fase.

**Fonte ufficiale:** profilo **F-FT**, Flutter `animations` **2.0.11**, commit `bb97da8ec627466fdb45cdd36e2c0e35dee40e9e`. Consultato nuovamente il [sorgente `fade_through_transition.dart`](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/fade_through_transition.dart), simboli `FadeThroughTransition`, `_ZoomedFadeInFadeOut`, `_ZoomedFadeIn`, `_FadeOut`; durata dal contenitore [`PageTransitionSwitcher`](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/page_transition_switcher.dart). Nessun valore importato da F-current, Standard M3 o molle Expressive.

| Proprietà | Porting della ricetta F-FT |
| --- | --- |
| Durata complessiva | 300 ms, origine temporale unica `DocumentTimeline` |
| Uscente | Opacità campionata → 0 nei primi 90 ms, Legacy Accelerate `(0.4,0,1,1)`; mantiene 0 fino alla pulizia. In un cambio ordinario parte da 1 e non si sposta né scala |
| Entrante | Opacità 0 e scala 0.92 fino a 90 ms, poi 0 → 1 e 0.92 → 1 in 210 ms, Legacy Decelerate `(0,0,0.2,1)`; centro della superficie, nessuna traslazione |
| Riempimento | `ColoredBox` della fonte mappato al ruolo esistente `--bg` nei temi chiaro/scuro; le card conservano `--surface`. Nessun nuovo colore |
| Indicatori | Stato `aria-current` aggiornato dal codice applicativo al commit; nessuna animazione nuova della barra/rail o dell'indicatore |

**Perimetro e integrazione:** `createFadeThroughTransition` è un gestore indipendente nello stesso modulo del servizio Shared Axis X, la cui funzione resta invariata. `registerPanelTransitions` acquisisce un ticket soltanto per coppie fra `calendarPanel`, `configPanel` e `settingsPanel`, dopo le guardie iniziali e prima di reset e disabilitazioni temporanee. La destinazione viene aperta dal flusso esistente; l'effetto parte dopo il completamento del coordinatore e il ripristino dello stato operativo, prima del focus già previsto. Il coordinatore non attende le animazioni. Un rifiuto della conferma, un errore o un ticket superato non avviano effetti. Nessun Fade Through per stessa destinazione, avvio, refresh, cambio calendario o percorsi contestuali manuale/modifica; `showPanel` cancella soltanto un eventuale effetto principale precedente.

**Adattamenti Web dichiarati:**

- Una sola copia visiva uscente, `inert`, `aria-hidden`, non puntabile, con controlli fuori dall'ordine Tab; rimossi ID, nomi/associazioni form, relazioni ARIA, live region esplicite e gestori inline. La copia non ha classe `active`. Gli alias `data-motion-source-id` preservano le poche regole CSS basate sugli ID senza duplicare identità. Il servizio non aggiunge annunci né chiama `focus()`.
- Navigazioni rapide: acquisizione della superficie ancora visibile, compresi opacità/trasformazione correnti, prima di cancellare l'effetto precedente; nessuna pila di copie, coda o callback obsoleta. Diversamente dal contenitore Flutter, che può mantenere più figli uscenti, il Web mantiene una sola copia e l'ultimo stato accettato è subito operativo.
- Il normale focus programmato sul titolo/controllo di destinazione non cancella la transizione. Pointer, tastiera, rotella e tocco nel contenuto terminano l'effetto prima dell'interazione; Tab dalla navigazione lo termina prima di spostare il focus. Nessun evento viene impedito. Scroll anche annidato, resize, visual viewport/tastiera, pannello nascosto, uscita/visibilità pagina e attivazione del movimento ridotto annullano e puliscono gli effetti.
- `panelMotionViewport` comprende solo la regione dei pannelli: intestazione, stato operativo e navigazione restano esterni. Il wrapper non è trasformato e non introduce un contenitore di scroll. La griglia esistente del calendario è trasferita sul nuovo wrapper mantenendo la card scorrevole; altezza finale immediata, nessuna animazione/fissaggio dell'altezza. Clipping temporaneo della copia alla regione corrente; scroll dei discendenti della copia ripristinato dopo l'inserimento, scroll reale mai impostato dal servizio. Le regole dell'editor mobile e i suoi elementi fixed/sticky restano invariati.
- Se fra acquisizione e riproduzione cambiano posizione/larghezza della regione di oltre 1 CSS px, si usa il risultato statico. Questa tolleranza è una guardia geometrica Web, non un parametro Material. Movimento ridotto iniziale, capacità mancanti (`inert`, WAAPI, token, timeline) o errore parziale WAAPI comportano lo stesso fallback. Nessuna modifica applicativa dipende dall'esito dell'effetto.

**File interessati in questa fase:** `src/app.js`, `src/services/motion.js`, `index.html`, `styles/motion.css`, `styles/base.css`, `styles/calendar.css`, `styles/panels.css`, `sw.js`, `tests/motion.test.mjs`, `tests/calendar-selector.test.mjs`, `tests/service-worker.test.mjs`, `docs/design-system.md`, questo documento e `AGENTS.md`. Gli adattamenti di base/calendario/pannelli servono al wrapper e alla fedeltà della copia; nessuna variazione estetica, regola applicativa o dipendenza aggiuntiva. Modifiche locali precedenti preservate; pagina diagnostica temporanea non toccata. Cache **`turni-gloria-v33`**, stesso precache di **29 risorse**, strategia di aggiornamento invariata.

**Risultati automatici effettivi:**

| Verifica | Esito |
| --- | --- |
| Servizio motion mirato | **59 superati**: 30 casi Shared Axis esistenti e 29 nuovi su Fade Through/interazioni fra gestori |
| Integrazione mirata 9.9.6 | **2 superati**: tutte le coppie principali, stessa destinazione, commit/focus/`aria-current`, copia prima del reset e del lock, bozza annullata/confermata, comando concorrente rifiutato, ingresso/ritorno contestuale senza effetto, dati invariati |
| Suite completa finale | **478 superati, 0 falliti, 0 cancellati, 0 saltati**, uscita 0 (`node --test tests/*.test.mjs`) |
| Sintassi | **46 file JS/MJS**, nessun errore |
| Diff | Nessun errore con `core.whitespace=cr-at-eol`, senza cambiare configurazioni Git |
| Service Worker | Test precache/grafo import, offline e aggiornamento superati, v33 e 29 risorse |

I test motion usano oggetti DOM/WAAPI controllati: verificano tracce, proprietà, guardie e pulizia, **non** interpolazione grafica, albero accessibile reale, fluidità, layout misurato nel browser o annunci di screen reader. I test d'integrazione usano il doppio IndexedDB esistente; non sono prove del database reale. Nessuna regressione funzionale rilevata nei casi automatici; nessun errore tecnico rimasto aperto. La prima esecuzione completa ha superato 477 test; aggiunta la protezione Tab con relativo caso, la suite finale ne ha superati 478. Nessun parametro approvato Shared Axis è stato variato.

**Verifiche manuali ancora necessarie — dati di prova, v33 attiva:**

1. Verificare la versione attiva dopo il normale ciclo di aggiornamento PWA (chiudere le altre finestre dell'app e riaprirla se la nuova versione è in attesa). Atteso: v33 e risorse aggiornate, nessuna cancellazione dei dati o ricarica automatica introdotta.
2. Provare tutte le direzioni fra Calendario, Tipologie e Impostazioni, anche a partire da mese, settimana ed elenco. Atteso: uscente dissolto prima dell'ingresso, entrante lievemente scalato dal centro, nessuna traslazione, barra/rail e intestazione fermi; destinazione e indicatore aggiornati subito, nessuna transizione cliccando la destinazione corrente.
3. Alternare rapidamente le destinazioni, anche prima dell'ingresso completo. Atteso: ultima destinazione accettata corretta, nessun flash a opacità piena, copia residua o comando inutilizzabile. Provare a usare un controllo subito dopo l'apertura: l'effetto termina e il comando funziona normalmente.
4. Creare una bozza Tipologie, cambiare sezione e scegliere prima Resta qui/Esc, poi Scarta e continua. Atteso: nel primo caso stessa bozza e focus sul comando di origine, nessun Fade Through; nel secondo un solo cambio accettato, senza modifica alle conferme esistenti. Durante il dialogo nessun secondo cambio accettato.
5. Usare Tab/Shift+Tab e attivazione da tastiera; controllare anche con screen reader. Atteso: focus previsto dal flusso esistente, nessuna tappa nella copia, nessun titolo/annuncio duplicato. Il normale focus iniziale non tronca l'effetto; Tab e l'interazione completano subito il contenuto.
6. Scorrere il calendario e le Impostazioni, cambiare sezione, poi scorrere/ruotare/ridimensionare durante il movimento. Atteso: nessun salto aggiunto allo scroll applicativo, copia coerente con la porzione precedente; annullamento statico se cambia la geometria. Nessuno scroll orizzontale o ritaglio persistente del focus. Controllare viewport 320, 393, 600 e 1280 px e temi chiaro/scuro/automatico.
7. Entrare dal giorno in inserimento e modifica, tornare, usare Avanti/Indietro nell'editor con tastiera mobile aperta. Atteso: percorsi e guardie invariati, nessun Fade Through contestuale; Shared Axis X approvata, data, azioni, scorrimento e ritorno al giorno conservati.
8. Attivare movimento ridotto prima dell'avvio e durante una transizione, poi disattivarlo. Atteso: cambio immediato senza moto nel primo caso, pulizia immediata nel secondo e nessuna ripartenza spontanea. Provare browser mobile e PWA installata su dispositivo reale; fluidità, safe area e comportamento della tastiera restano da valutare.

**Esito aggiornato:** resa visiva approvata dall'utente, verifiche automatiche concluse positivamente; fase non formalmente chiusa per le verifiche manuali specifiche ancora prive di conferma. Gli adattamenti Web sopra elencati non cambiano la ricetta F-FT approvata. Nessuno scostamento funzionale dal piano; il nuovo incarico separato non dichiara superate le verifiche residue.

### 8.6 Incarico successivo — tipografia, capsule e transizioni delle viste

**Autorizzazione e stato aggiornato:** implementazione completata e validazione automatica precedente positiva (501 test). L'utente ha successivamente confermato **esito visivo positivo per transizioni Mese/Settimana/Elenco, capsula di selezione e tipografia**, giudicate soddisfacenti. L'approvazione visiva generale non certifica screen reader, contrasto forzato, testo ingrandito, movimento ridotto dinamico, tastiera mobile o PWA installata: le verifiche reali non confermate restano aperte, comprese quelle della 9.9.6 (§8.5), senza chiusura complessiva implicita. L'intervento riguarda parti delle tappe 2, 5 e 7; non avvia menu/dialoghi, gesture o altri pattern. Un nuovo incarico autorizza soltanto allineamento documentale e navigazione temporale (§8.7).

**Blocco 1 — tipografia e spunte.** Scala parziale documentata nel Design System §4.3: legende/opzioni Tema/Vista 14/20 px equivalenti, senza variazione della legenda fra Mese mobile e altre viste; date complete e corpo Settimana/Elenco espliciti a 14/20 px; badge delle righe 12/16 px. Mese conserva numeri compatti a 13 px equivalenti e badge a 11 px, giorni della settimana 12 px; dimensioni ora espresse tramite token `rem`. Periodo comune 18–20 px e dettaglio condiviso invariati. Pesi locali e densità sono scelte del prodotto, non una scala Material integralmente importata.

Tolte le spunte CSS dai soli radio Tema/Vista. Restano `checked`, nomi nativi, legende e comportamento tastiera. Peso e contorno aggiornati subito; contorno selezionato e focus separati. In contrasto forzato: selezione `CanvasText`, focus tratteggiato `Highlight`, niente capsula decorativa. Conservate spunte di successo in schermate/dialoghi, radio del tipo di inserimento, select nativi ICS e gruppi dinamici delle tipologie/turni.

**Blocco 2 — capsula approvata.** Fonte W, commit **`86a9ab8b346eb38c333f1fa81d870ef52587fc12`**, Material Web 2.5.0, [`tabs/internal/tab.ts`](https://github.com/material-components/material-web/blob/86a9ab8b346eb38c333f1fa81d870ef52587fc12/tabs/internal/tab.ts), simboli `ANIMATE_INDICATOR`, `getKeyframes`; `_tab.scss` per `transform-origin: bottom left`. Profilo interamente distinto da F-FT:

| Proprietà | Implementazione |
| --- | --- |
| Tempo | 250 ms, `--motion-duration-selection-indicator` |
| Curva | `cubic-bezier(0.3,0,0,1)`, `--motion-easing-emphasized-web`: approssimazione Emphasized dichiarata da W, non percorso esatto né spring |
| Geometria | Posizione/larghezza dei segmenti misurate; `translateX(from.left − to.left) scaleX(from.width / to.width)` → `transform: none`, mantenendo la correzione Safari della fonte |
| Proprietà del prodotto | Capsula piena con palette/raggio esistenti, anziché sottolineatura Tabs; radio mantenuti, nessun `role=tab` aggiunto |
| Semantica | Stato nativo, testo/peso e contorno selezionato immediati; decorazione unica per gruppo, `aria-hidden`, inerte e non puntabile; nessuna gestione del focus nel servizio |

Il cambio dei colori e dei metadati del tema resta immediato. Si anima solo la decorazione dei gruppi con ID `themeOptions` e `calendarViewOptions`; nessuna capsula sulle altre scelte. CSS `checked` è il ripiego statico, anche senza JS/WAAPI/token; contrasto forzato esclude la decorazione. Movimento ridotto iniziale/dinamico, ridimensionamento del gruppo/finestra/visual viewport, caricamento font e pannello riaperto producono assestamento statico. `ResizeObserver` è opzionale; resize della finestra resta disponibile come ripiego.

**Adattamenti Web dichiarati:** il retarget campiona il rettangolo dipinto prima di cancellare l'effetto precedente, senza code o callback obsolete. Le misure sono convertite nelle coordinate locali del gruppo per non incorporare la scala del Fade Through principale. Inizializzazione e riapertura non animano; aggiornare la stessa scelta non riavvia l'effetto. La preferenza Web ridotta usa risultato statico anche dove W conserva un fade; nessun valore di tempo/curva aggiunto arbitrariamente. Nessuna libreria o motore spring.

**Blocco 3 — contenuto calendario.** Fonte F-FT già fissata, Flutter animations 2.0.11, commit **`bb97da8ec627466fdb45cdd36e2c0e35dee40e9e`**: 300 ms, uscita 90 ms e ingresso 210 ms dopo i primi 90 ms, scala 0.92, rispettive curve Legacy Accelerate/Decelerate; nessuna traslazione. `createFadeThroughTransition` aggiunge una variante locale `{ content: true }`, conservando i default e i parametri del Fade Through principale. La funzione Shared Axis X resta invariata.

`calendarViewViewport` contiene solo `#calendar`; selettore, periodo, frecce e dettaglio sono esterni. L'handler mantiene l'aggiornamento esistente della data/anno/mese e il renderer; il movimento presenta lo stato già accettato. Il Fade Through non si applica a stessa vista, avvio, cambio periodo o refresh; il successivo §8.7 aggiunge Shared Axis X solo ai comandi del periodo. Tutti i rendering pubblici e i cambi pannello interrompono la copia locale. Prima dell'acquisizione principale, copia locale eliminata e capsule assestate: niente snapshot annidati o doppie trasformazioni. I percorsi contestuali e le guardie delle bozze non cambiano.

La copia locale è inerte, nascosta all'accessibilità, senza ID/name/associazioni duplicate; mantiene il layout `grid` e usa `--surface` come riempimento. I selettori mensili ora separano il pannello reale con `#calendar` dal pannello-copia con gli alias `data-motion-source-id`; la copia locale non modifica il risultato del `:has()` sul pannello reale. Il padding dei giorni settimanali nella copia mensile ha una regola propria.

**Precisazione geometrica rispetto al piano:** il calendario conserva le differenze di impaginazione compatta già esistenti fra viste. La copia locale viene presentata nel frame finale della regione; un cambiamento verticale di tale frame dovuto al rendering non forza il fallback (come invece avviene nel profilo dei pannelli principali). Variazione della larghezza/posizione orizzontale o scroll/clamp di un antenato fra acquisizione e riproduzione comportano risultato statico. Questo evita di neutralizzare tutti i cambi Mese ↔ altre viste a causa dei margini/padding esistenti, senza animare/fissare altezze o riscrivere il layout. Nessun nuovo reset/restauro dello scroll reale; il focus resta al controllo previsto dal flusso esistente. Interazione, resize, scroll e movimento ridotto interrompono gli effetti. L'allineamento percepito nelle diverse altezze richiede verifica visiva.

**File modificati nell'incarico:** `AGENTS.md`, `docs/design-system.md`, questo documento, `index.html`, `src/app.js`, `src/components/calendar.js`, `src/services/motion.js`, `styles/base.css`, `styles/calendar.css`, `styles/panels.css`, `styles/motion.css`, `sw.js`, `tests/motion.test.mjs`, `tests/calendar-selector.test.mjs`, `tests/service-worker.test.mjs`. Modifiche locali precedenti preservate; nessun cambio a persistenza, dati, versionamento tipologie, editor mobile o regole dei turni. Pagina diagnostica non toccata. Cache **`turni-gloria-v34`**, stesso precache di **29 risorse**, nessuna modifica al ciclo di aggiornamento.

**Verifiche automatiche effettivamente eseguite:**

| Controllo | Risultato |
| --- | --- |
| Servizio motion mirato | **79 superati**: 59 preesistenti e 20 nuovi casi su capsule/F-FT locale; inclusi i 30 Shared Axis già presenti |
| Nuova integrazione mirata | **3 superati**: tutte le sei direzioni, stato/focus/data/scroll e dati; cancellazione locale prima del cambio sezione/periodo; tema immediato, radio persistenti, reduced motion |
| Regressioni mirate tema, 9.9.6, editor mobile e selettore | **15 superati** nella prima verifica del codice, poi inclusi nella suite completa |
| Suite completa | **501 superati, 0 falliti, 0 cancellati, 0 saltati**, uscita 0, `node --test tests/*.test.mjs` |
| Sintassi | **46 file JS/MJS**, 0 errori |
| Controlli statici aggiuntivi | Nesting HTML e unicità degli ID, perimetro del viewport locale e whitespace dei sei file non tracciati della lavorazione: positivi; non sono validazione/rendering HTML nel browser |
| Diff | Nessun errore con CRLF gestiti tramite `core.whitespace=cr-at-eol`, senza configurazioni globali modificate |
| Service Worker | Precache/grafo import, offline e aggiornamento superati, v34 e 29 risorse |

Le prove DOM/WAAPI controllate verificano curve/fasi, geometria simulata, interruzioni, fallback e proprietà delle risorse; **non certificano** interpolazione grafica reale, contrasto forzato del browser, fluidità, albero accessibile, annunci screen reader o PWA installata. I test IndexedDB mantengono il doppio esistente e non provano il database reale. Nessuna regressione funzionale rilevata nei casi coperti; nessun errore applicativo rimasto aperto. Nessun browser/server avviato per questo incarico, nessuna dipendenza aggiunta, nessun branch, commit o push.

**Checklist delle verifiche reali specifiche — approvazione visiva generale registrata, singoli controlli non automaticamente certificati; riferimento originario v34:**

1. Completare il normale aggiornamento PWA senza cancellare dati. Atteso: v34 e nuove risorse, nessuna ricarica automatica introdotta. L'installazione e l'offline reale richiedono dispositivo/browser.
2. Confrontare Mese, Settimana ed Elenco a 320/393/600/1280 px e con testo ingrandito al 200%. Atteso: legende e opzioni coerenti, badge più leggibili nelle righe, numeri mensili compatti, dettaglio e titolo del periodo invariati; nessun overflow orizzontale e opzioni su più righe ancora raggiungibili.
3. Tema e Vista: nessuna spunta decorativa, selezione evidente senza dipendere dal colore. Tab/Shift+Tab e frecce dei radio mantengono la semantica nativa; con screen reader una sola scelta selezionata e nessun elemento decorativo annunciato. In contrasto forzato: contorno selezionato e focus tratteggiato distinti, niente capsula.
4. Cambiare rapidamente le opzioni, anche tornando a una scelta ancora in movimento. Atteso: capsula unica che riparte dal punto visibile, stato subito corretto, testo non scalato e nessuna coda. Ridimensionare o ingrandire il testo durante il movimento: assestamento sul segmento selezionato.
5. Scegliere Chiaro/Scuro/Sistema e cambiare il tema del sistema. Atteso: colori e metadati immediati; nessuna dissolvenza globale del tema. Con Sistema selezionato, un cambio del sistema non sposta la capsula. Verificare chiaro/scuro anche nella PWA.
6. Provare tutte le sei direzioni fra viste, anche con molti turni, turni notturni, tipologie mancanti e mese vuoto. Atteso: solo il contenuto sfuma, entrante scala lievemente dopo l'uscita; comandi e dettaglio non animati, data selezionata e significato delle frecce conservati. Valutare l'allineamento nel frame finale fra layout di diversa altezza.
7. Scorrere profondamente un elenco e cambiare vista, poi scorrere/interagire durante l'effetto. Atteso: normale comportamento/clamp dello scroll, nessun reset aggiunto; effetto statico se il rendering modifica lo scroll. Alternare cambio vista e cambio sezione: nessuna copia annidata o residua. Nell'incarico §8.6 le frecce restavano immediate; la successiva navigazione temporale è verificata separatamente al §8.7.
8. Attivare movimento ridotto prima dell'avvio e durante capsula/Fade Through, poi disattivarlo. Atteso: risultato immediato e nessuna ripartenza spontanea. Provare riapertura pannelli e ritorno alla PWA.
9. Ricontrollare bozze/Resta qui/Esc/Scarta, ingressi e ritorni contestuali, Shared Axis X Avanti/Indietro e tastiera mobile. Atteso: comportamenti approvati, data/azioni/scroll dell'editor e ritorno al giorno invariati. Confermare separatamente i controlli reali ancora aperti della 9.9.6, senza dedurli dai test automatici.

**Esito aggiornato:** implementazione approvata visivamente dall'utente, con validazione automatica precedente positiva e verifiche reali specifiche ancora aperte. L'adattamento della capsula è approvato; la precisazione geometrica locale sopra descritta non varia i parametri ufficiali. Il nuovo incarico autorizza soltanto le fasi 0–1 del piano progressivo, non sheet, dialoghi, menu o altre fasi; nessun commit/push.

### 8.7 Fasi 0–1 — allineamento documentale e navigazione temporale

**Perimetro dell'incarico fasi 0–1** approvato con test pertinenti e suite completa. La Fase 0 registra l'esito visivo positivo di viste/capsula/tipografia (§8.6). La Fase 1 aggiunge Shared Axis X al precedente/successivo in Mese, Settimana ed Elenco. L'utente ha successivamente confermato **esito visivo positivo della Shared Axis X temporale**. Restano aperte le prove reali specifiche non confermate, comprese quelle della 9.9.6 (§8.5). L'incarico seguente A–C è circoscritto al §8.8.

**Fonte ufficiale:** F-SA X, Flutter `animations` **2.0.11**, commit **`bb97da8ec627466fdb45cdd36e2c0e35dee40e9e`**. Riletti [`shared_axis_transition.dart`](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/shared_axis_transition.dart) (`SharedAxisTransition`, `_EnterTransition`, `_ExitTransition`, `_FlippedCurveTween`) e [`page_transition_switcher.dart`](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/page_transition_switcher.dart) per la durata default. Si riutilizza integralmente la funzione `createSharedAxisTransition` già approvata; **nessuna modifica a `src/services/motion.js`, `src/components/manual.js`, CSS motion o parametri dell'editor**.

| Traccia | Precedente / successivo |
| --- | --- |
| Durata | 300 ms, stessa origine `DocumentTimeline` per tutte le tracce |
| Successivo | Entrante +30 → 0 CSS px, uscente dalla trasformazione campionata verso −30 px; Legacy `(0.4,0,0.2,1)` |
| Precedente | Entrante −30 → 0 CSS px, uscente verso +30 px; stessa Legacy e stacking pop della fonte |
| Opacità uscente | Campionata → 0 nei primi 90 ms, Legacy Accelerate `(0.4,0,1,1)`; mantiene 0 fino alla pulizia |
| Opacità entrante | 0 fino a 90 ms, poi → 1 in 210 ms, Legacy Decelerate `(0,0,0.2,1)` |
| Riempimento e regione | `--surface` già usato dalla ricetta; solo `#calendar` in `calendarViewViewport`, con classe locale `motion-shared-axis-viewport` |

Titolo del periodo, frecce, selettore e dettaglio restano esterni alla regione animata. Il titolo si aggiorna subito; nessuna animazione dei controlli, del layout responsive o dell'altezza. Nessun nuovo effetto per apertura iniziale, refresh applicativo, selezione di un giorno o campi dell'editor.

**Date e stato:** il corpo precedente di `changeMonth` è conservato in `updatePeriod`, eseguito sincronicamente una sola volta dal wrapper. Settimana cambia la data di ±7 giorni e ne deriva anno/mese; Mese ed Elenco cambiano mese/anno e selezionano oggi quando il periodo di destinazione è il mese corrente, altrimenti il giorno 1. Nessuna modifica a turni, persistenza, versionamento tipologie, guardie delle bozze o percorsi contestuali. Un fallimento dell'effetto non annulla né ripete l'aggiornamento applicativo.

**Coordinamento e adattamenti Web:**

- `initializeCalendarViewMotion` possiede un'istanza F-FT per le viste e una nuova istanza indipendente F-SA X per i periodi, usando lo stesso viewport. Inizio della navigazione temporale: cancella soltanto F-FT, poi F-SA campiona il periodo eventualmente ancora visibile prima della cancellazione/ricostruzione. Il rendering rimuove i vecchi effetti, ma la copia preparata e staccata sopravvive per la nuova transizione. Una sola copia, nessuna coda o callback obsoleta; retarget e push/pop sono quelli del servizio approvato.
- Preparare un cambio vista cancella prima F-SA. Cambi pannello e rendering pubblici cancellano entrambe le istanze. Le frecce interrompono inoltre il Fade Through principale prima dell'acquisizione, anche per attivazioni programmatiche. I punti di cancellazione già presenti nella navigazione principale rimuovono la copia temporale prima dello snapshot: nessun annidamento fra periodi, viste e sezioni.
- Il servizio non sposta il focus: resta al comando usato. Se il focus è già dentro il contenuto da ricostruire, la ricetta usa il risultato statico; l'eventuale ripristino sul giorno resta quello del renderer esistente. Questo limite va verificato anche sui browser mobili che non focalizzano i pulsanti al tocco.
- Pointer, tastiera, focus nel contenuto, rotella, tocco, resize, visual viewport, visibilità pagina, uscita pagina e movimento ridotto interrompono secondo il servizio esistente. Un listener aggiuntivo di scroll in cattura copre anche la card scorrevole e lo scroll annidato, che non propaga per bubbling; ha durata dell'istanza, viene rimosso alla reinizializzazione/distruzione e non viene aggiunto a ogni pressione.
- Prima/dopo il rendering si confrontano posizione e larghezza del viewport e gli scroll degli antenati. Scostamenti geometrici oltre 1 CSS px o uno scroll/clamp prodotto dal layout causano risultato statico e pulizia prima della presentazione dell'effetto. La tolleranza è una guardia Web, non un parametro Material. Non si imposta né ripristina lo scroll reale; si conserva il normale comportamento del browser quando il nuovo contenuto è più corto. L'altezza resta quella del periodo finale e la copia usa il contenimento già previsto dalla ricetta.
- Movimento ridotto iniziale, WAAPI/inert/token/timeline indisponibili, errori parziali o geometria non misurabile mantengono lo stato finale senza copie. La copia visiva è inerte, nascosta all'accessibilità, senza ID, nomi/associazioni form o live region duplicate. Nessun timer, lock aggiuntivo o salvataggio dipendente dall'animazione.

**File modificati in questo incarico:** `AGENTS.md`, `docs/design-system.md`, questo documento, `index.html`, `src/app.js`, `src/components/calendar.js`, `sw.js`, `tests/calendar-selector.test.mjs`, `tests/service-worker.test.mjs`. Modifiche locali precedenti preservate; pagina diagnostica non toccata. Cache **`turni-gloria-v35`**, stesso precache di **29 risorse**; ciclo di aggiornamento invariato, senza `skipWaiting` o ricaricamenti automatici aggiunti. Nessuna dipendenza o refactoring estraneo.

**Verifiche automatiche effettivamente eseguite:**

| Controllo | Esito |
| --- | --- |
| Nuovi test mirati periodi | **20 superati**, `node --test --test-name-pattern=periodi tests/calendar-selector.test.mjs` |
| Regressioni mirate viste/tema, navigazione principale e calendario | **7 superati** nella prima verifica del codice, poi inclusi nella suite completa |
| Servizio motion e Service Worker | **93 superati** (79 motion preesistenti, compresi 30 Shared Axis, e 14 Service Worker) |
| Suite completa finale | **521 superati, 0 falliti, 0 cancellati, 0 saltati**, uscita 0, `node --test tests/*.test.mjs` |
| Sintassi | **46 file JS/MJS**, 0 errori |
| Diff | Nessun errore con `core.whitespace=cr-at-eol`, senza modificare configurazioni globali |
| Service Worker | v35 e 29 risorse; grafo delle dipendenze, precache, offline e aggiornamento superati nell'ambiente automatico |

I 20 nuovi casi coprono direzione e quattro tracce/fasi in tutte le viste, stacking, stato immediato e dati persistiti invariati, focus e scroll simulati, passaggi anno e febbraio bisestile, ritorno al mese corrente, 50 pressioni alternate, interruzioni, cambio vista/sezione/refresh, fallback per focus interno/API/token/geometria/scroll clamp, movimento ridotto iniziale e dinamico e rimozione dei listener alla reinizializzazione/distruzione.

Le prove DOM/WAAPI/IndexedDB sono controllate e simulate: **non** dimostrano rendering/interpolazione reale, fluidità, clipping/focus visibile, propagazione DOM reale dello scroll, annunci screen reader, concorrenza IndexedDB reale o comportamento della PWA installata. Nessuna nuova prova browser/dispositivo è attribuita all'agente; nessun browser/server avviato per questo incarico. Nessuna regressione funzionale rilevata nei casi coperti; nessun errore tecnico rimasto aperto. Le prove reali residue delle fasi precedenti restano aperte nonostante l'approvazione visiva generale.

**Verifica manuale ancora necessaria — dati di prova, v35 attiva:**

1. Completare il normale aggiornamento dell'app/PWA e controllare v35, senza cancellare dati. Atteso: nuove risorse e nessun ricaricamento automatico introdotto; offline reale da confermare nel browser/dispositivo.
2. In Mese, Settimana ed Elenco usare Successivo e Precedente. Atteso: contenuto entrante da destra/uscente a sinistra andando avanti, versi opposti tornando indietro, dissolvenze separate; controlli fermi rispetto all'effetto e titolo immediato. Nessuna traslazione dell'intero pannello o del dettaglio.
3. Controllare dicembre/gennaio, febbraio bisestile, mesi vuoti/pieni e ritorno al mese corrente. Atteso: ±7 giorni per Settimana; oggi nel mese corrente o giorno 1 per Mese/Elenco, secondo la regola precedente. Turni e dati invariati.
4. Premere rapidamente e alternare direzioni, poi cambiare vista e sezione mentre l'effetto è in corso. Atteso: ultimo periodo accettato, nessuna coda, lampo a opacità piena, copia annidata o comando bloccato; Fade Through e capsule già approvati preservati.
5. Scorrere un elenco lungo e passare a un periodo più corto, scorrere/interagire durante l'effetto, ruotare/ridimensionare. Atteso: normale scroll/clamp senza reset aggiunto; risultato statico quando la geometria o lo scroll cambiano; nessun overflow orizzontale o ritaglio persistente. Verificare chiaro/scuro e 320/393/600/1280 px, testo ingrandito e PWA reale.
6. Usare Tab/Shift+Tab e attivazione da tastiera; verificare anche con screen reader. Atteso: focus al comando usato o ripristino del giorno dal renderer nel fallback, mai sulla copia; nessun duplicato accessibile. Controllare anche il caso di focus sul giorno prima di un tocco su Precedente/Successivo, che può comportare fallback statico.
7. Attivare movimento ridotto prima dell'avvio e durante l'effetto, poi disattivarlo. Atteso: aggiornamento immediato, pulizia e nessuna ripartenza spontanea. Ricontrollare Shared Axis X dell'editor, tastiera mobile, bozze e percorsi contestuali senza modifiche; sheet/dialoghi/menu mantengono il comportamento precedente.

**Esito aggiornato** delle fasi 0–1, implementazione e validazione automatica positive, approvazione visiva della navigazione temporale registrata. Le prove reali specifiche non confermate nell'elenco precedente rimangono aperte. I risultati v35/521 test documentano quell'incarico. Il successivo aggiornamento è al §8.8.

### 8.8 Fasi A–C — sheet del giorno e blur modale

**Approvazione registrata.** L'utente conferma l'esito visivo positivo della Shared Axis X temporale e, successivamente, delle fasi A–C. Approva il movimento della sheet del giorno e il blur attuale, comprese tinta e intensità nei temi chiaro e scuro. Restano aperte accessibilità e prestazioni non effettivamente svolte, oltre alle prove reali specifiche dei §8.5–8.8 non confermate singolarmente.

**Perimetro approvato.** Fase A documentale, Fase B apertura/chiusura della sheet mobile del giorno, Fase C blur condiviso iniziale 2 px. La coreografia CSS dei dialoghi generali conserva i valori precedenti. Il dettaglio desktop resta inline. Editor, Shared Axis X, Fade Through, capsule, percorsi contestuali e protezione delle bozze conservano il loro contratto.

#### Fonti e profilo effettivamente portato

Consultati i seguenti file AndroidX allo stesso commit C `9ca0b820a58815a9780e676aff48e9aa268174fa`.

| File e simboli | Utilizzo |
| --- | --- |
| `BottomSheet.kt`, `BottomSheet`, `showMotion`, `hideMotion` | Binding Standard show DefaultSpatial 0.9/700, hide FastEffects 1/3800 |
| `ModalBottomSheet.kt`, `scrimAlpha`, `ScrimAlphaAnimation` | Opacità 0↔1 con DefaultEffects 1/1600 |
| `MotionScheme.kt`, `StandardMotionTokens.kt`, generatore 41.1.19 | Valori damping ratio/stiffness delle tre molle |
| `SheetDefaults.kt`, `SheetState.animateTo`, `verticalScaleUp`, `verticalScaleDown` | Posizione e velocità ereditate, compensazione dell'overshoot mantenendo le proporzioni del contenuto |
| `SpringSimulation.kt`, `updateValuesSeconds`; `FloatAnimationSpec.kt`, `FloatSpringSpec` | Soluzione analitica per valore/velocità e soglia Float 0.01 |
| `SpringEstimation.kt`, `estimateUnderDamped`, `estimateCriticallyDamped` | Durata dipendente da distanza/velocità/soglia, sei iterazioni iniziali, Newton con tolleranza 0.001 s e limite 100 iterazioni |
| `ComposeAnimationCoreFlags.kt`; `Animation.kt`, `TargetBasedAnimation` | Precisione nanosecondi attiva al pin, snap finale al target e velocità finale zero |
| `androidHostTest/.../SpringEstimationTest.kt` | Consultato il criterio numerico di confronto prima/dopo la soglia. Il test Android originale richiede il runtime Android e non è stato eseguito |

I sorgenti Material3 e animation-core sono rispettivamente nelle cartelle `compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3/` e `compose/animation/animation-core/src/commonMain/kotlin/androidx/compose/animation/core/`. Il servizio contiene attribuzione AndroidX e la licenza Apache 2.0 è conservata in `docs/licenses/androidx-Apache-2.0.txt`. [Material3 al commit adottato](https://github.com/androidx/androidx/tree/9ca0b820a58815a9780e676aff48e9aa268174fa/compose/material3/material3/src/commonMain/kotlin/androidx/compose/material3), [animation-core allo stesso commit](https://github.com/androidx/androidx/tree/9ca0b820a58815a9780e676aff48e9aa268174fa/compose/animation/animation-core/src/commonMain/kotlin/androidx/compose/animation/core).

**Adattamenti Web.** `src/services/sheet-motion.js` valuta la soluzione analitica tramite `requestAnimationFrame`. La durata viene stimata dalle formule ufficiali e troncata a nanosecondi prima della conversione al clock Web in millisecondi. I valori iniziali, la soglia e gli output usano `Math.fround` nei punti Float del riferimento. Il clock e le funzioni matematiche restano quelli del browser. I CSS px rappresentano le coordinate della superficie Web, con le safe area e lo spazio della navigazione mobile già esistenti. Hidden è sotto il fondo del visual viewport, Expanded coincide con la posizione CSS corrente. Il porting comprende solo i due regimi di molla effettivamente usati e due posizioni. Le gesture, le ancore parziali e il predictive back Android appartengono a fasi successive.

Durante l'overshoot, scala verticale della superficie e scala inversa del contenuto riproducono `verticalScaleUp/Down`. Posizione, velocità e opacità correnti alimentano l'inversione rapida. Ogni frame appartiene a un'operazione identificata, così callback precedenti ed eventi nativi `close` accodati non chiudono una nuova apertura. Resize, cambio del visual viewport, pagina nascosta e cambio della preferenza motion assestano l'effetto. Movimento ridotto, API mancanti o errore di rendering applicano la presentazione finale immediata.

**Ciclo modale e focus.** Il dialogo nativo conserva modalità e focus. X, Esc e backdrop avviano l'uscita e chiudono al termine della presentazione, coerentemente con la richiesta di dismiss della sheet AndroidX. Durante questa breve fase il dialogo rimane realmente aperto e modale. Le azioni Aggiungi/Modifica e le chiusure tecniche per navigazione, aggiornamento o breakpoint cancellano sincronicamente l'effetto e chiudono subito, senza attendere frame o promesse. Il focus torna alla giornata dopo dismiss, salvo presenza di un'altra modale prioritaria. Il cambio mobile/desktop conserva lo spostamento del contenuto e la gestione del focus esistenti. Lo scroll interno resta del contenuto originale.

#### Blur condiviso

**Scelta visiva del prodotto approvata dall'utente.** `blur(2px)` su `.day-detail-sheet::backdrop`, `.calendar-toolbar-sheet::backdrop` e `.app-dialog::backdrop`, inclusa l'esportazione ICS. Il blur è statico. La sola opacità del backdrop della sheet segue la molla DefaultEffects. La tinta tematica leggera usa `--modal-blur-scrim`, con gli stessi RGB dello scrim del tema e alpha 0.24 nel chiaro e 0.32 nello scuro. Tinta e intensità nei due temi hanno approvazione visiva esplicita. Le superfici in primo piano restano opache. I menu desktop, i contenuti inline e i controlli nativi conservano la presentazione precedente.

Il blur storico è rintracciabile in `styles/dialog.css` al commit `853950d41c88752372ff4ebbbf760140a1178668`, con rimozione in `344f37dbf773ff212952c9e2ba2c0db89e2a9ef3`. La nuova implementazione recupera il valore 2 px richiesto, integrandolo nella palette corrente.

Un blocco `@supports` applica la tinta leggera insieme a `backdrop-filter` o al prefisso WebKit. Il fallback conserva `--scrim` con alpha 0.6/0.68 quando il filtro manca. `prefers-reduced-transparency`, dove riconosciuto, usa uno sfondo opaco del tema e rimuove il filtro. Contrasto forzato usa Canvas/CanvasText, backdrop opaco e bordo riconoscibile. La precedenza dei selettori coperti conserva un solo backdrop visibile anche in questi casi. Un osservatore delle sole modali individuate segue l'ordine reale delle aperture e rende trasparenti i backdrop sottostanti. Un browser privo di MutationObserver mantiene i normali backdrop nativi, con possibile sovrapposizione delle tinte. L'osservatore gestisce anche rimozione e riapertura di una modale.

`styles/base.css` dichiara gli stessi token `--bg`, `--scrim` e `--modal-blur-scrim` su root e sui tre backdrop modali, nei due temi, per conservare i colori anche nei browser precedenti all'ereditarietà di `::backdrop`. Il token animato dell'opacità usa invece il fallback statico 1 quando tale ereditarietà manca. Il filtro rimane dichiarato con valore letterale 2 px e prefisso WebKit. Compatibilità effettiva, soprattutto sulle versioni precedenti di Safari, e prestazioni richiedono prova reale. [MDN backdrop-filter](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/backdrop-filter), [Safari 18 e filtro senza prefisso](https://webkit.org/blog/15865/webkit-features-in-safari-18-0/), [Ereditarietà del backdrop](https://developer.chrome.com/blog/css-backdrop-inheritance), [Preferenza di trasparenza ridotta](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-transparency).

#### Verifiche e limiti

Il porting è confrontato con una rappresentazione analitica indipendente dei valori/velocità, con bisezione indipendente della soglia critica e con l'inviluppo ufficiale sottosmorzato. Le tolleranze di confronto sono 0.0001 unità per la posizione, 0.001 unità/s per la velocità e 0.002 ms per la durata. Le verifiche coprono anche inversioni con velocità ereditata e ultimo attraversamento della soglia. Il confronto numerico usa le coordinate del modello Web. L'esecuzione di Kotlin/Compose su Android resta esclusa dagli esiti automatici qui riportati.

| Verifica eseguita | Risultato |
| --- | --- |
| Nuovi test mirati | 31 casi, 28 in `sheet-motion.test.mjs` e 3 integrazioni nei veri percorsi applicativi di `calendar-selector.test.mjs` |
| Suite completa | **552 superati, 0 falliti, 0 cancellati, 0 saltati**, uscita 0, `node --test tests/*.test.mjs` |
| Sintassi | **49 file JS/MJS**, 0 errori |
| Diff | Controllo positivo con terminatori CRLF considerati, configurazione Git solo per il comando |
| Service Worker | Cache **v36**, **30 risorse**; grafo delle dipendenze, installazione, offline e aggiornamento verificati nell'ambiente controllato |

I casi comprendono matematica e durata delle tre molle, compensazione dell'overshoot, riapertura/velocità e callback obsolete, chiusure native accodate, resize/visual viewport, movimento ridotto iniziale e dinamico, pagina nascosta, API/geometria mancanti ed errori CSS, ordine delle modali, selettori di fallback e mantenimento della ricetta dei dialoghi generali. Le integrazioni verificano X/Esc/backdrop, focus, breakpoint desktop, Aggiungi/Modifica immediati e dati invariati. La prima esecuzione mirata aveva rilevato un selettore non supportato dal DOM simulato. Il fixture è stato esteso alla ricerca dei dialoghi aperti e la verifica ripetuta è positiva.

In questo incarico sono stati modificati o aggiunti `AGENTS.md`, `docs/design-system.md`, questo documento, `docs/licenses/androidx-Apache-2.0.txt`, `src/components/calendar.js`, `src/services/sheet-motion.js`, `styles/base.css`, `styles/motion.css`, `sw.js`, `tests/calendar-selector.test.mjs`, `tests/sheet-motion.test.mjs` e `tests/service-worker.test.mjs`. Modifiche locali precedenti preservate. Il nuovo modulo è incluso nel precache. Il normale ciclo di aggiornamento del Service Worker conserva la propria strategia.

Le prove numeriche e i doppi DOM/IndexedDB non certificano la resa nativa Android, il focus del browser, annunci screen reader o prestazioni del blur. Nessun server, browser o dispositivo è stato avviato dall'agente. L'utente ha successivamente approvato visivamente sheet e blur nei due temi. Le verifiche specifiche di accessibilità e prestazioni non svolte rimangono aperte.

#### Procedura manuale rimanente

1. Completare il normale aggiornamento a cache v36, con dati di prova conservati. Aprire anche offline. Atteso caricamento delle 30 risorse, compreso `sheet-motion.js`, secondo il normale ciclo del Service Worker.
2. A 320 e 393 px selezionare un giorno vuoto e uno con più turni nelle tre viste. Atteso ingresso dal basso, focus su Chiudi dettaglio, contenuto leggibile e scroll interno utilizzabile. Controllare safe area e navigazione inferiore nella PWA installata.
3. Chiudere con X, Esc e pressione/rilascio sul backdrop. Atteso uscita verso il basso, ripristino del focus sulla giornata. Un gesto iniziato dentro la sheet e terminato fuori conserva la regola di chiusura preesistente.
4. Ripetere apertura e chiusura rapidamente e invertire un dismiss con una nuova apertura disponibile. Atteso una sola superficie, traiettoria continua, nessuna chiusura tardiva e comandi utilizzabili. Durante l'ingresso attivare Aggiungi e Modifica. Atteso passaggio immediato all'editor e normale protezione delle bozze.
5. Ruotare, ridimensionare attraverso 600 px e controllare a 600/1280 px. Atteso dettaglio inline desktop, nessuna animazione della sheet desktop, focus coerente, nessun overflow o trasformazione residua. Ripetere con tastiera mobile visibile e viewport ridotto.
6. Provare dialogo generale, esportazione ICS e azioni calendario mobile nei temi chiaro/scuro. Atteso blur 2 px sul solo sfondo, testo in primo piano nitido e contrastato. Verificare anche più modali sovrapposte, aprendo un dialogo sopra una sheet quando il flusso lo consente. Atteso un solo scrim/filtro attivo e focus nella superficie prioritaria.
7. Con filtro disabilitato o browser privo di supporto, controllare lo scrim di ripiego. Attivare contrasto forzato e trasparenza ridotta dove disponibile. Atteso sfondo riconoscibile e contenuto/contorni leggibili, senza blur nelle preferenze che lo escludono.
8. Attivare movimento ridotto prima dell'avvio e durante ingresso/uscita. Atteso assestamento immediato, nessuna coda o animazione spontanea dopo la disattivazione. Provare Tab/Shift+Tab, Esc e screen reader. Atteso contenimento nativo del focus e ritorno coerente alla chiusura.
9. Su smartphone/PWA reale verificare fluidità, consumi percepiti, scrolling lungo e più aperture. Verificare ancora Shared Axis X dell'editor e temporale, Fade Through, capsule e bozze. Le prove reali precedenti dei §8.5–8.7 rimangono aperte finché confermate singolarmente.

**Stato aggiornato.** Fasi A–C approvate visivamente dall'utente. Prove reali specifiche di accessibilità e prestazioni non confermate ancora aperte. Gli incarichi successivi richiedono approvazione separata.

#### Rinnovo A–C dopo l'intervento PWA

**Ricognizione e riuso.** All'inizio di questo incarico sheet, solver, focus, coordinamento dei backdrop e 31 test originari A–C erano già presenti. Riutilizzata questa implementazione. Riletti allo stesso pin AndroidX `9ca0b820a58815a9780e676aff48e9aa268174fa` i binding di `BottomSheet.kt` e `ModalBottomSheet.kt`, il solver `SpringSimulation.kt` e lo stimatore `SpringEstimation.kt`. Confermati DefaultSpatial per apertura, FastEffects per chiusura, DefaultEffects per scrim, conversioni Float, algoritmo critico e tolleranza Newton. Le molle conservano valori 0.9/700, 1/3800 e 1/1600, con soglia 0.01 e durata calcolata dalla sorgente. Il servizio `sheet-motion.js` viene validato nella forma già presente.

Il cambio della data selezionata e il rendering del dettaglio rimangono sincroni. Aggiungi, Modifica e chiusure tecniche interrompono subito la presentazione. Il dismiss volontario mantiene la modalità nativa durante l'uscita e poi chiude, come descritto sopra. Due nuovi casi verificano Aggiungi e Modifica mentre è già in corso una chiusura, includendo focus, pannello attivo, dati e assenza di callback tardive. Un nuovo controllo statico verifica tinta leggera, selettori di supporto e ripieghi. La ricetta dei dialoghi generali resta quella CSS esistente.

**Distribuzione.** Cache v38 con le stesse 31 risorse della v37, comprendenti `sheet-motion.js` e il bootstrap PWA autonomo. La versione aumenta per distribuire i CSS aggiornati. Si conserva il ciclo di attivazione differita e cache-first. Le modifiche locali dell'incarico PWA e l'esito manuale positivo nell'uso normale rimangono registrati. Gli aggiornamenti con bozze aperte e più istanze restano esplicitamente da provare.

**Validazione corrente.** Test mirati positivi, **43 casi sheet/Service Worker** e **6 integrazioni selezionate del calendario**. Suite completa con **570 superati, 0 falliti, 0 cancellati e 0 saltati**, uscita 0. Superati **51 controlli sintattici JS/MJS** e controllo del diff con gestione CRLF. I tre nuovi casi riguardano tinta/ripiego e Aggiungi/Modifica durante l'uscita. Il confronto delle molle è numerico e i test di ciclo/focus usano un DOM controllato. Le verifiche CSS controllano dichiarazioni e selettori. L'esecuzione di Kotlin/Compose, il rendering del browser, la leggibilità reale e le prestazioni su smartphone/PWA richiedono conferma manuale. Nessun browser o server dell'app è stato avviato dall'agente.

In questo rinnovo sono stati modificati `AGENTS.md`, `docs/design-system.md`, questo documento, `styles/base.css`, `styles/motion.css`, `sw.js`, `tests/calendar-selector.test.mjs`, `tests/service-worker.test.mjs` e `tests/sheet-motion.test.mjs`. Le modifiche locali PWA preesistenti sono preservate. Nessun problema tecnico rimasto aperto nei casi automatici coperti. L'utente ha successivamente approvato le scelte visive locali di alpha insieme al blur 2 px.

**Procedura di questa revisione.** La prova visiva generale di sheet e blur nei due temi ha esito positivo confermato dall'utente. I punti 2–9 descrivono anche verifiche specifiche di accessibilità, compatibilità e prestazioni, ancora da confermare dove non svolte. I riferimenti v36/v38 documentano le versioni di quell'incarico. L'approvazione visiva conserva questo perimetro.

### 8.9 Revisione dei contorni Tema/Vista e del pulsante azioni

**Perimetro autorizzato.** Dopo l'approvazione visiva A–C, l'utente richiede di alleggerire i bordi nei gruppi Tema/Vista e nel pulsante azioni calendario, preservando selezione, focus, menu e animazioni. L'intervento riguarda `styles/panels.css` e `styles/calendar.css`. I servizi JavaScript e il markup conservano il proprio contratto.

**Fonte ufficiale consultata.** Standard Icon Button W, commit `86a9ab8b346eb38c333f1fa81d870ef52587fc12`, token v0.192, `_md-comp-icon-button.scss`. I simboli `unselected-icon-color` e gli stati unselected focus/hover/pressed usano on-surface-variant e i valori `_md-sys-state.scss`, hover 0.08, focus/pressed 0.12. Il ruolo è mappato al token TURNI `--muted`. Superficie trasparente e forma arrotondata seguono il componente standard. Il target 48 px e il glyph esistenti sono adattamenti Web del prodotto. [Token Icon Button al pin W](https://github.com/material-components/material-web/blob/86a9ab8b346eb38c333f1fa81d870ef52587fc12/tokens/versions/v0_192/_md-comp-icon-button.scss), [State Layer allo stesso pin](https://github.com/material-components/material-web/blob/86a9ab8b346eb38c333f1fa81d870ef52587fc12/tokens/versions/v0_192/_md-sys-state.scss).

**Selettori.** I due gruppi conservano radio nativi e capsula già approvata, adattamento dei Tabs descritto al §8.6. I contorni decorativi e i separatori visibili sono rimossi. Bordi trasparenti preservano le dimensioni occupate dove necessario. Rimosse le cornici pseudo-elemento della variante calendario. Peso 700 e stato selezionato restano immediati, riempimento statico nel fallback. Hover 8% e pressione/focus 12% sono livelli CSS immediati con inset shadow. Sono una resa Web statica degli State Layer, senza introdurre nuove animazioni o ripple.

**Focus e contrasto forzato.** I selettori mantengono outline visibile di 3 px. In contrasto forzato il selezionato ha contorno CanvasText, la capsula è esclusa e il focus ha outline tratteggiato Highlight esterno, offset 2 px. Questo lo separa anche dal riempimento Highlight/HighlightText di hover e pressione. Il pulsante azioni conserva il focus globale ordinario, con ripiego ButtonFace/ButtonText e outline Highlight tratteggiato in contrasto forzato. Gli stati disabilitati conservano i selettori esistenti. Hover è limitato a dispositivi che lo supportano. Nessuna dimensione dell'area touch è ridotta.

**Distribuzione e controllo mirato originari.** Cache v39, stesse 31 risorse, per distribuire i due CSS aggiornati. Controllo statico di selettori, ordine/specificità, stati simultanei hover/focus, geometria e diff. Due casi di regressione CSS predisposti in `tests/motion.test.mjs` e versione attesa aggiornata in `tests/service-worker.test.mjs`. I test inizialmente non furono eseguiti secondo la modalità manuale corrente. L'incarico successivo ha autorizzato esplicitamente la loro esecuzione, con **2 superati, 0 falliti**, e i controlli tecnici. I casi restano inclusi anche nella successiva suite completa del §8.10.

**Approvazione e chiusura v39.** L'utente riferisce esito visivo positivo dei controlli senza bordi. Approvazione registrata, due test CSS predisposti superati e controllo del diff positivo. L'intervento v39 è chiuso. I controlli specifici di accessibilità, contrasto forzato e prestazioni non confermati restano aperti. Il presente esito conserva il perimetro della verifica effettiva.

**Prova visiva richiesta.** Aggiornare normalmente a v39 e verificare nei due temi Tema e Mese/Settimana/Elenco, selezione rapida e ripiego statico con movimento ridotto. Attesi capsula leggibile e assenza di contorni decorativi. Usare Tab/Shift+Tab e frecce native sui radio. Atteso focus sempre riconoscibile e selezione accessibile conservata. Provare hover, pressione e pulsante azioni, quindi chiusura del menu con Esc, backdrop e pulsante secondo la variante. In contrasto forzato verificare separatamente selezione, focus e focus insieme a hover/pressione. Ripetere a 320/393/600/1280 px e con testo ingrandito. Annotare eventuali overflow o focus ritagliati. Le prove di accessibilità e prestazioni A–C non svolte restano aperte.

### 8.10 Trascinamento orizzontale nella sola vista Mese

**Approvazione manuale v40.** L'utente ha provato lo swipe nella vista Mese e conferma esito positivo per direzione, sensibilità e passaggio al mese successivo o precedente. Approvazione registrata limitatamente a questi aspetti. Restano aperte le prove specifiche non confermate, inclusi gesti di sistema ai bordi e altri dispositivi. Le altre verifiche di accessibilità, compatibilità, prestazioni e ciclo PWA conservano il proprio stato.

**Regione e contratto.** Il riconoscitore è collegato al solo `#calendar` vivo, quando ha `role="grid"`, la vista è Mese e il pannello calendario è attivo. Titolo, frecce, selettore, dettaglio, sheet e editor sono esterni. Nessun gesto di navigazione è collegato a Settimana/Elenco. Il gesto parte nella griglia e termina anche fuori dai suoi bordi, usando Pointer Events e cattura del puntatore dopo il riconoscimento orizzontale. Supportati touch, penna e trascinamento con pulsante principale del mouse. Le frecce restano l'alternativa disponibile.

**Riferimenti ufficiali consultati.** FE Flutter 3.22.0 al commit `5dcb86f68f239346676ceb1ed1ea385bd215fba1`. `material/calendar_date_picker.dart`, `_MonthPickerState`, compone un `PageView.builder` per i mesi. `gestures/events.dart`, `computeHitSlop`, collega mouse a `kPrecisePointerHitSlop` e touch/stylus a `kTouchSlop` di `gestures/constants.dart`, rispettivamente **1 e 18 unità logiche**. `widgets/page_view.dart`, `PageScrollPhysics._getTargetPixels`, arrotonda la pagina e aggiunge uno spostamento di 0.5 secondo la velocità. In assenza di velocità, l'arrotondamento individua il confine di metà pagina. [Calendario Material FE](https://github.com/flutter/flutter/blob/5dcb86f68f239346676ceb1ed1ea385bd215fba1/packages/flutter/lib/src/material/calendar_date_picker.dart), [Soglie FE](https://github.com/flutter/flutter/blob/5dcb86f68f239346676ceb1ed1ea385bd215fba1/packages/flutter/lib/src/gestures/constants.dart), [Pager FE](https://github.com/flutter/flutter/blob/5dcb86f68f239346676ceb1ed1ea385bd215fba1/packages/flutter/lib/src/widgets/page_view.dart).

**Adattamento Web e scelte del prodotto.** Il gesto è un comando discreto al rilascio, collegato allo stesso `changePeriod` delle frecce. La griglia resta nella posizione corrente durante il riconoscimento. Il feedback aggiunto è il cursore grabbing sul desktop, senza animazione. Il cambio accettato usa la Shared Axis X esistente, profilo F-SA già approvato, con i suoi fallback. Questa composizione riutilizza la navigazione temporale attuale. Il pager interattivo Flutter e la sua molla di assestamento restano un riferimento distinto dal comando Web implementato.

Le unità logiche sono mappate a CSS px. Riconoscimento oltre 18 px touch/penna o 1 px mouse, con prevalenza dello spostamento orizzontale. Uno spostamento inizialmente verticale oltre la tolleranza chiude la candidatura per tutta la sequenza. Il commit richiede al rilascio uno spostamento orizzontale **almeno pari a metà della larghezza iniziale della griglia**, ancora dominante sulla componente verticale. La soglia è simmetrica fra le due direzioni. Si sceglie un criterio di sola distanza per rendere prevedibile il gesto breve, escludendo il ramo fling/velocità del pager FE. Questa è una decisione Web esplicita, senza nuove durate, curve o soglie di velocità. Al massimo un mese per sequenza, verso sinistra Successivo e verso destra Precedente. L'inversione verso l'origine può annullare il commit. Nessun salvataggio dipende dal gesto.

**Scroll, tap e interruzioni.** `touch-action: pan-y pinch-zoom` è applicato soltanto alla griglia Mese quando le API necessarie sono disponibili. Scroll verticale e pinch restano al browser. Dopo l'acquisizione orizzontale i move cancellabili vengono consumati. Il click di puntatore della stessa sequenza è soppresso, anche per un drag breve o interrotto. Una nuova pressione primaria azzera la soppressione. Le attivazioni con `detail=0`, comprese tastiera e attivazioni assistive, restano disponibili. Il tap ordinario conserva selezione del giorno e apertura della sheet.

Pointercancel, perdita della cattura, secondo puntatore, scroll, resize/visual viewport, blur, pagina nascosta, pagehide e tastiera annullano il gesto. Rendering, cambio vista/sezione e distruzione passano dalla cancellazione già centralizzata del calendario. I controlli di operazione in corso, app inert/aria-busy e modali aperte escludono la navigazione. API mancanti mantengono le interazioni esistenti. I gesti riservati dal sistema ai bordi dello schermo possono causare pointercancel e richiedono prova sul dispositivo.

**Data, focus e motion.** Le regole attuali restano eseguite dal renderer, oggi nel mese corrente oppure giorno 1 negli altri mesi. Il riconoscitore conserva il focus esistente. Se il focus è interno alla griglia, rimane il fallback statico già applicato dalla navigazione temporale per preservarlo. Con focus esterno e geometria/scroll stabili viene usata la Shared Axis X. Movimento ridotto applica lo stesso cambio mese immediato. Le copie uscenti conservano inert e aria-hidden. Il gesto è cancellato prima dell'avvio di un effetto concorrente sulla regione.

**Verifiche.** 23 test del riconoscitore e 3 integrazioni applicative mirate superati. Coperti direzioni, commit al rilascio, un solo cambio, gesto breve/invertito, scroll verticale, click/tastiera, annullamenti, multitouch, 50 sequenze rapide, API/cattura mancanti, destroy e CSS limitato alla griglia. Le integrazioni verificano regole della data e Shared Axis X, click soppresso, tap/sheet, esclusione delle altre viste, cambio vista, focus interno/esterno, movimento ridotto e snapshot IndexedDB simulato invariato. Durante lo sviluppo sono state corrette due asserzioni del nuovo codice di test. Non risultano problemi tecnici aperti nei casi mirati coperti. Suite completa finale **598 superati, 0 falliti, 0 cancellati e 0 saltati**, uscita 0, comprendente i due test CSS di chiusura v39. Superati **53 controlli sintattici JS/MJS** e controllo del diff considerando CRLF. I 26 nuovi casi riguardano il gesto Mese.

**Distribuzione.** Cache v40, **32 risorse**, con `src/services/calendar-swipe.js` aggiunto al precache. Strategia cache-first e attivazione differita conservate. Le modifiche locali precedenti restano preservate. Sono stati modificati o aggiunti `AGENTS.md`, Design System, questa specifica, `src/services/calendar-swipe.js`, `src/components/calendar.js`, `src/app.js`, `styles/calendar.css`, `sw.js`, `tests/calendar-swipe.test.mjs`, `tests/calendar-selector.test.mjs` e `tests/service-worker.test.mjs`.

**Limiti delle prove.** I test usano eventi sintetici, clock/DOM/WAAPI e IndexedDB controllati. Restano da verificare su touchscreen reale l'arbitraggio con lo scroll, il tap/click nativo dopo la cattura, i gesti riservati al sistema, la sensibilità sul desktop, il focus del browser e la fluidità della PWA. Nessun server/browser dell'app avviato dall'agente.

**Procedura tattile richiesta.**

1. Completare il normale aggiornamento a v40 con 32 risorse e preservare i dati. In Mese, trascinare la griglia oltre metà larghezza, sinistra e destra. Atteso un solo mese al rilascio e regole della data uguali alle frecce.
2. Provare gesto breve, inversione verso l'origine e trascinamenti rapidi. Attesi mese corrente quando il criterio non è raggiunto, al massimo un cambio per sequenza e nessuna apertura involontaria del dettaglio.
3. Toccare normalmente i giorni e poi riprovare un tap dopo un drag annullato. Attesi selezione e sheet normali. Provare swipe con sheet aperta, altre modali, Settimana ed Elenco. Attesa nessuna navigazione tramite gesto in questi contesti.
4. Scorrere verticalmente partendo da un giorno, provare diagonali, pinch, secondo dito, rotazione e gesto dal bordo del dispositivo. Attesi scroll/zoom del browser e annullamento senza mese cambiato quando il sistema interrompe il gesto.
5. Sul desktop trascinare con pulsante principale, anche uscendo dalla griglia, poi usare frecce, tastiera e menu. Attesi controlli normali e nessuna cattura residua.
6. Ripetere con movimento ridotto, nei due temi, con focus su un giorno e con focus esterno. Attesi aggiornamento immediato nel caso ridotto/fallback focus e Shared Axis X negli altri casi idonei. Controllare scorrimento e passaggi rapidi verso altre viste/sezioni.
7. Provare PWA installata e offline, 320/393/600/1280 px e testo ingrandito. Annotare sensibilità della soglia di metà griglia, fluidità e qualsiasi click indesiderato. Restano aperte le altre verifiche di accessibilità, prestazioni e aggiornamenti con bozze/multiple istanze già documentate.

### 8.11 Dialoghi e menu — v41 approvata visivamente, prove specifiche aperte

**Approvazione visiva dell'utente.** Provata la v41 nel browser e su smartphone. L'utente conferma apertura e chiusura di dialoghi, menu e azioni calendario fluide e funzionanti e approva la resa visiva osservata. Restano aperte le verifiche specifiche non confermate, comprese screen reader, focus nativo approfondito, prestazioni misurate e PWA installata. Anche gli altri casi della procedura seguente conservano lo stato aperto quando manca una conferma specifica. I risultati automatici già registrati restano distinti da questa prova manuale. La cache resta v41 con 33 risorse.

**Incarico autorizzato.** Profili W-D per dialoghi generali e finestra ICS, W-M per azioni calendario desktop e azioni dei calendari nelle Impostazioni. Le azioni calendario su mobile mantengono semantica di sheet modale e riutilizzano C. Shared Axis X, Fade Through, gesture Mese, bozze, risultati applicativi e posizionamento dei menu conservano il proprio contratto. Nessuna dipendenza aggiunta.

**Fonti rilette.** Material Web 2.5.0, commit `86a9ab8b346eb38c333f1fa81d870ef52587fc12`. Letti `DIALOG_DEFAULT_OPEN_ANIMATION`, `DIALOG_DEFAULT_CLOSE_ANIMATION` e ciclo di vita in `dialog.ts`, oltre alle tracce di apertura/chiusura in `menu.ts` e ai rispettivi SCSS. Tempi e curve sono quelli dei §5.5–5.6. I menu attuali aprono verso il basso e chiudono verso l'alto, con compensazioni del contenuto pari all'identità in questi rami. La fase conserva il posizionamento esistente. [Ricetta Dialog al pin W](https://github.com/material-components/material-web/blob/86a9ab8b346eb38c333f1fa81d870ef52587fc12/dialog/internal/animations.ts), [ciclo di vita Dialog](https://github.com/material-components/material-web/blob/86a9ab8b346eb38c333f1fa81d870ef52587fc12/dialog/internal/dialog.ts), [implementazione Menu](https://github.com/material-components/material-web/blob/86a9ab8b346eb38c333f1fa81d870ef52587fc12/menu/internal/menu.ts).

**Porting W-D.** `createMaterialDialogMotion` esegue tracce WAAPI coordinate con origine temporale comune. Traslazione verticale −50→0 px in 500 ms Emphasized W, fondo della superficie da 35% a 100% e opacità in 50 ms, titolo/contenuto in 250 ms con primi 50 ms trasparenti, azioni in 300 ms con primi 150 ms trasparenti. L'uscita usa 150 ms Emphasized Accelerate, altezza 100→35%, fondo che sfuma negli ultimi 50 ms e contenuti in 100 ms. La superficie nativa resta semanticamente aperta e utilizzabile durante l'ingresso. Il prompt distingue campi e azioni annidate. Il vecchio ingresso 160 ms/8 px/0,98 è rimosso.

**Adattamenti Web e decisioni di prodotto.** Il fondo è presentato dal pseudo-elemento `::before` della superficie, mantenendo il contenuto sopra. Il profilo W anima lo scrim 0↔0.32. TURNI ne normalizza l'inviluppo a 0↔1 sopra la tinta approvata .24/.32 nei due temi, con blur 2 px costante. Il fallback senza filtro mantiene lo scrim approvato. Questa mappatura conserva la decisione visiva v38 ed esplicita la differenza dal valore assoluto W.

W attende la fine dell'uscita prima della chiusura nativa. TURNI chiude subito il dialogo nativo e mantiene i risultati legati al suo evento `close` esistente. La presentazione uscente vive per al massimo 150 ms in un DIV fisso, inerte, `aria-hidden`, senza ID e riferimenti duplicati o input attivi. Il livello ha `pointer-events: none`, non possiede modalità, focus o callback applicative. Una nuova superficie gestita cancella le copie precedenti. Le copie scompaiono anche alla prima nuova interazione, allo scroll o al ridimensionamento. Le chiusure esterne native e quelle durante l'ingresso adottano il fallback immediato. L'evento `close` obsoleto viene ignorato quando il dialogo è già riaperto. Le richieste restano accodate dal servizio centrale, con risultati e focus del contratto preesistente.

Il backdrop dei dialoghi generali e di ICS mantiene la politica esistente di mancata chiusura al click esterno. Esc e pulsanti chiudono secondo il contratto di ciascun dialogo. L'uscita ICS conserva i valori visibili nella copia mentre lo stato del file viene invalidato dal normale percorso di chiusura. Con altre modali native aperte, la chiusura adotta il fallback immediato. Una copia nel documento sarebbe collocata sotto il top layer nativo. Il fallback evita il doppio scrim e conserva focus e ordine delle superfici.

**Porting W-M.** `createMaterialMenuMotion` misura l'altezza finale e applica 0→altezza in 500 ms Emphasized W. Opacità superficie in 50 ms, voci in 250 ms con ritardo `i·250/N`. Chiusura fino al 35% in 150 ms Emphasized Accelerate, opacità superficie 50 ms dopo 100 ms, voci in ordine inverso con durata 50 ms e ritardo `50+i·50/N`. Con zero voci il ciclo è vuoto. Le voci nascoste sono escluse. Le azioni e gli stati HTML si aggiornano subito. La copia uscente è inerte e priva di backdrop.

Un wrapper DIV decorativo mantiene padding, gap e identità dei pulsanti mentre la superficie varia altezza. Il wrapper resta fra le aperture e viene rimosso prima del cambio di variante desktop/mobile. La delega delle azioni nelle Impostazioni verifica l'appartenenza al menu anche attraverso il wrapper. Semantica dei pulsanti, Tab, Esc e click esterno conservano il comportamento attuale. Le geometrie ancorate e il contenuto lungo richiedono prova reale, soprattutto con testo ingrandito.

**Azioni calendario mobile.** Riutilizzato `createDaySheetMotion` con la sheet già esistente. Molle C al commit `9ca0b820a58815a9780e676aff48e9aa268174fa`, apertura DefaultSpatial .9/700, uscita FastEffects 1/3800, scrim DefaultEffects 1/1600, soglia Float .01 e durata calcolata come al §8.8. ×, Esc e backdrop avviano l'uscita volontaria. La scelta ICS annulla subito l'effetto e chiude la sheet prima di aprire la finestra. Cambio breakpoint e chiusure tecniche sono immediati. La riapertura interrompe l'uscita e riparte dallo stato corrente con il solver esistente.

**Interruzioni e fallback.** I controller rimuovono effetti, fill e listener a fine corsa o annullamento. Preferenze mutate, pagina nascosta, pagehide, scroll e cambi di viewport riportano alla presentazione stabile. Un ResizeObserver, dove disponibile, interrompe l'ingresso del dialogo quando cambia dimensione, anche con messaggi o tastiera. Movimento ridotto, trasparenza ridotta e contrasto forzato adottano dialoghi e menu statici. API WAAPI, animazione pseudo-elementi, inert o foglio motion mancanti mantengono l'interfaccia statica. Il rilevamento del pseudo-elemento viene verificato prima di mantenere la coreografia. Nessuna operazione attende `Animation.finished`.

**Verifiche automatiche effettive.** Suite completa con **623 test superati, 0 falliti, 0 cancellati e 0 saltati**. I 25 casi aggiunti comprendono 20 prove del servizio DOM/WAAPI controllato e 5 integrazioni su coda dialoghi, chiusura esterna, ICS, wrapper menu/focus e azioni calendario mobile. Coperti tempi/curve, pulizia, riaperture, evento close obsoleto, risultati delle richieste, Esc, backdrop della sheet, azione ICS immediata e fallback accessibili. Aggiornate le asserzioni CSS e Service Worker. Durante lo sviluppo corretta la configurazione di una nuova prova del menu per mantenere la propagazione degli eventi del documento nel DOM simulato. Superati 55 controlli sintattici JS/MJS e controllo del diff con gestione CRLF. Le prove controllate non verificano rendering, focus nativo, top layer o annunci di screen reader reali.

**Distribuzione.** Cache **v41**, **33 risorse**, con `src/services/surface-motion.js` nel precache. Strategia cache-first, risorse versionate, attivazione differita, protezioni delle bozze e registrazione autonoma conservate. File di questo incarico `AGENTS.md`, Design System, questa specifica, `src/services/surface-motion.js`, `src/app.js`, `src/components/dialog.js`, `src/components/share.js`, `styles/motion.css`, `sw.js`, `tests/surface-motion.test.mjs`, `tests/dialog.test.mjs`, `tests/share.test.mjs`, `tests/calendar-selector.test.mjs`, `tests/sheet-motion.test.mjs` e `tests/service-worker.test.mjs`. Modifiche locali precedenti preservate.

**Procedura per le verifiche specifiche residue.** La prova visiva generale nel browser e su smartphone è approvata dall'utente. L'agente ha eseguito i controlli automatici registrati sopra. Per i casi specifici ancora privi di conferma, nei temi chiaro e scuro e con v41 attiva, resta la procedura seguente.

1. Aprire una conferma generale e il prompt Rinomina. Attesi apertura coordinata di fondo, testo e azioni, blur/tinta v38, focus iniziale sicuro. Confermare, annullare e premere Esc. Attesi risultato corretto e ritorno al controllo di origine, anche chiudendo subito durante l'ingresso.
2. Provare due richieste consecutive nel normale flusso applicativo. Attesa una sola richiesta attiva e risultato individuale corretto, senza residui visivi o focus sulla copia. Cliccare il backdrop di un dialogo generale o ICS. Attesa conservazione della politica attuale senza chiusura esterna.
3. Aprire ICS, cambiare periodo/calendario, preparare e scaricare il file, poi chiudere con pulsante ed Esc. Attesi contenuto e download corretti, uscita visiva, focus sul pulsante azioni. Riaprire rapidamente. Attesa nuova finestra utilizzabile con stato del file azzerato.
4. Su desktop aprire il menu ⋯ del calendario e quelli dei calendari nelle Impostazioni. Attesi crescita e voci scaglionate, ancoraggio invariato, Tab e focus riconoscibili, Esc/click esterno e azioni immediati, nessun blur del menu. Ripetere apertura/chiusura rapida e con testo ingrandito.
5. Su smartphone aprire le azioni calendario, chiudere con ×, Esc dove disponibile e backdrop. Attesi profilo della sheet e ritorno focus. Durante l'uscita scegliere o riaprire quando raggiungibile. Attese interruzione coerente e assenza di comandi bloccati. Scegliere ICS subito dopo l'apertura e durante una chiusura raggiungibile. Atteso passaggio immediato alla finestra ICS.
6. Cambiare larghezza attraverso 600 px, ruotare il telefono, aprire la tastiera nel prompt, scorrere e sospendere/riprendere la pagina durante gli effetti. Attese pulizia delle copie, geometria stabile e nessuna superficie invisibile che intercetti input.
7. Provare movimento ridotto, contrasto forzato e trasparenza ridotta, anche cambiando preferenza durante l'effetto. Attesi stato finale immediato, focus e leggibilità riconoscibili. Verificare assenza di annunci duplicati con screen reader e assenza di tabulazione sulla copia uscente.
8. Ripetere in PWA installata e offline, a 320/393/600/1280 px e con contenuti lunghi. Verificare fluidità, blur e sovrapposizione delle modali. Le altre prove aperte, inclusi aggiornamenti con bozze e più istanze, conservano il proprio stato. Ogni ulteriore intervento richiede un nuovo incarico.

### 8.12 Modifica — Preparazione ↔ Editor, intervento 1, approvazione manuale v42

**Esito manuale comunicato dall'utente.** Provata la v42, il passaggio Preparazione ↔ Editor in Modifica è giudicato fluido e funzionante. Approvazione registrata limitatamente alla prova comunicata. Restano aperte le verifiche specifiche non eseguite su focus nativo approfondito, tastiera, rotazione, screen reader e PWA installata. I risultati automatici conservano il proprio ambito di copertura.

**Perimetro autorizzato.** Shared Axis X avanti tramite Continua da `editSetup` a `editEntry`, indietro tramite Indietro. Conservazione della proposta, focus e guardie esistenti. Inserimento, completamento, cambio fra turni alternativi, Ripristino e percorsi contestuali restano fuori da questo intervento. Approvazione visiva v41 e verifiche reali ancora aperte conservano lo stato registrato al §8.11.

**Fonte ufficiale riletta.** Flutter animations 2.0.11, commit `bb97da8ec627466fdb45cdd36e2c0e35dee40e9e`. `SharedAxisTransition`, `_EnterTransition`, `_ExitTransition`, `_FlippedCurveTween` e `PageTransitionSwitcher` definiscono il profilo F-SA X dei §5.1 e §8.3. Restano 300 ms, 30 CSS px, curve Legacy separate, fade 0–30% / 30–100% e stacking push/pop. Nessun nuovo valore temporale o spaziale. [Shared Axis al pin F](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/shared_axis_transition.dart), [PageTransitionSwitcher allo stesso pin](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/page_transition_switcher.dart).

**Implementazione.** `editStepViewport` e `editStepBody` contengono le sole due fasi. Nel primo intervento il riepilogo finale era esterno. Il §8.14 documenta la sua successiva inclusione nel corpo delle fasi. Il nuovo adattatore `createSharedAxisStepTransition` riusa lo stesso motore e le stesse quattro tracce del servizio tra giornate. `createSharedAxisTransition` conserva la propria API `run/cancel`, il rendering sincrono e la politica di focus precedente. Il corpo delle fasi è un flow-root locale. Il viewport resta fermo e applica il contenimento orizzontale soltanto durante l'effetto. Altezza e layout finali si aggiornano subito.

**Cattura e risultato applicativo.** Una copia staccata viene preparata prima del coordinatore, così evita i cambi temporanei di geometria e disabilitazione dovuti allo stato occupato. Validazione, conferme e cambio applicativo seguono il codice esistente. L'effetto viene presentato soltanto dopo esito accettato, guardia corrente e rilascio del coordinatore. Catture rifiutate, obsolete o inutilizzate vengono scartate nel `finally`, senza avviare effetti. Nessuna animazione prolunga il blocco operativo o ritarda risultati e comandi.

**Focus e dati.** La prima selezione nell'editor e il campo data al ritorno ricevono focus negli stessi punti del flusso esistente. L'adattatore delle fasi ammette il focus iniziale programmato. Pointer, digitazione, Tab, scroll e touch interrompono la presentazione prima di usare i controlli reali. La politica `focusin` della Shared Axis fra giornate resta invariata. Le copie sono inerti, aria-hidden e ripulite da identità, associazioni dei form, gruppi radio e regioni live duplicate. Il ritorno alla preparazione mantiene i campi proposti e il loro stato pendente. Nessuna scrittura è introdotta.

**Interruzioni e geometria Web.** Cattura e presentazione verificano posizione, larghezza e scroll degli antenati. Una variazione applica il fallback statico. L'altezza finale della fase resta immediata. Un ResizeObserver temporaneo, dove disponibile, interrompe successive variazioni di dimensione. Resize, scroll, VisualViewport, visibilità della pagina e nascondimento della regione rimuovono effetti e copie. La nuova cattura durante una transizione campiona la superficie visibile come il retarget Web già documentato al §8.3. Ticket superati o consumati vengono ignorati. Movimento ridotto e API/token mancanti conservano la UI statica. Rotazione, tastiera e clamp dello scroll richiedono prova reale.

**Verifiche automatiche effettive.** Suite completa con **636 test superati, 0 falliti, 0 cancellati e 0 saltati**. Aggiunti **13 casi**, di cui 10 sul servizio e 3 integrazioni applicative. Superati **55 controlli sintattici JS/MJS** e controllo del diff con gestione CRLF. Durante lo sviluppo corretta una data scelta dalla nuova prova di annullamento, che inizialmente caricava il record alternativo al posto di quello di origine. Copertura delle due direzioni, tracce e origine temporale Flutter, focus iniziale, conservazione della proposta e della persistenza, validazione fallita, conferma annullata/obsoleta, ticket superati, 50 passaggi rapidi, input, Tab, movimento ridotto, geometria e pulizia. Gli ambienti DOM/WAAPI e IndexedDB controllati mantengono i limiti delle verifiche precedenti.

**Distribuzione e file.** Cache v42, stesse 33 risorse, strategia e attivazione differita esistenti. File dell'intervento `AGENTS.md`, `docs/design-system.md`, questa specifica, `index.html`, `src/services/motion.js`, `src/components/edit-config.js`, `styles/motion.css`, `sw.js`, `tests/motion.test.mjs`, `tests/calendar-selector.test.mjs`, `tests/service-worker.test.mjs`. Modifiche locali precedenti preservate.

**Procedura per le verifiche specifiche residue.** La prova manuale generale della v42 è approvata. I singoli casi seguenti restano aperti quando manca una conferma specifica, nei temi chiaro/scuro, nel browser, su smartphone e in PWA installata.

1. Entrare in Modifica e tornare alla preparazione. Continua deve mostrare il turno con Shared Axis X avanti e focus sul turno selezionato. Indietro deve usare la direzione opposta e focalizzare la data.
2. Modificare tipologia e orari, tornare alla preparazione e riprendere la stessa data. Attesi proposta conservata e assenza di scritture fino al salvataggio esplicito.
3. Provare data mancante, giornata vuota e conferma di scarto annullata con pulsante o Esc. Attesi fase e proposta conservate secondo il flusso attuale, nessun effetto di avanzamento e focus previsto dalla validazione.
4. Alternare rapidamente Continua e Indietro, poi toccare un campo, usare Tab o scorrere durante il movimento. Attesi ultima fase accettata, comandi subito disponibili e assenza di copie o blocchi residui.
5. Aprire la tastiera, ruotare il telefono, ridimensionare attraverso 600 px e provare contenuti lunghi a 320/393/600/1280 px. Attesi campi raggiungibili, focus e scroll coerenti e fallback immediato quando cambia la geometria.
6. Attivare movimento ridotto prima e durante l'effetto. Attesi stato finale immediato, pulizia e assenza di ripartenze spontanee. Con screen reader verificare una sola regione attiva e nessun annuncio o controllo duplicato.
7. Ricontrollare ingresso diretto dal calendario, cambio turno, salvataggio, eliminazione, Inserimento tra giornate e superfici v41. Attesi comportamenti già approvati. Nessuna prova reale di questo intervento è attribuita all'agente. Attendere la verifica visiva dell'utente.

### 8.13 Inserimento — Preparazione ↔ Giornata, intervento 2, approvazione visiva v43

**Approvazione visiva comunicata dall'utente.** Provata la v43, la transizione Preparazione ↔ Giornata in Inserimento piace all'utente ed è approvata visivamente. Restano aperte le prove specifiche non confermate, comprese tastiera aperta, rotazione, screen reader e PWA installata. La conferma conserva il proprio ambito visivo. Le verifiche specifiche residue delle altre fasi mantengono il proprio stato.

**Perimetro.** Inizia dalla preparazione alla giornata, Indietro dalla prima giornata alla preparazione. Conservazione e ripresa della bozza, raccolta del turno corrente, conferme di scarto, data e focus mantengono le regole esistenti. La Shared Axis fra giornate conserva il proprio profilo. Il completamento, il cambio fra turni alternativi e il Ripristino mantengono i propri contratti.

**Fonte riletta.** Flutter animations 2.0.11, commit `bb97da8ec627466fdb45cdd36e2c0e35dee40e9e`, `shared_axis_transition.dart` e `page_transition_switcher.dart`. Riutilizzato F-SA X completo dei §5.1 e §8.3, con 300 ms, 30 CSS px, curve Legacy distinte, soglia 0.3 e stacking push/pop. Nessuna nuova curva, durata o soglia. [Shared Axis al pin F](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/shared_axis_transition.dart), [PageTransitionSwitcher](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/page_transition_switcher.dart).

**Integrazione.** `manualStepViewport` e `manualStepBody` contengono Preparazione e Giornata. Nel secondo intervento il riepilogo di completamento era esterno. Il §8.14 documenta la sua successiva inclusione nel corpo delle fasi. Il controller cattura una copia staccata prima dell'operazione e la presenta dopo il suo esito accettato. Guardie e focus esistenti restano immediati. Catture rifiutate, obsolete o inutilizzate vengono scartate nel finally. La navigazione tra giornate cancella prima la presentazione della fase. Il ritorno alla preparazione annulla un eventuale effetto della giornata prima della cattura.

**Adattamento Web del frame mobile.** La fase iniziale segue il flusso della pagina, la giornata occupa il viewport. Il posizionamento fixed viene ospitato dal frame esterno. La card `manualEntry` diventa statica al suo interno, conservando dimensioni, padding, scroll e layout grid già approvati. Altezza e offset VisualViewport vengono sincronizzati sul frame, mantenendo anche il contratto dei valori sul contenitore originale. Il corpo animato lascia stabile il frame e i suoi riferimenti geometrici. La gestione di altezza ridotta rimane nei contenitori di scroll esistenti.

Il servizio delle fasi aggiunge un'opzione esplicita per questo cambio di frame. La copia uscente è fissata al rettangolo originario e conserva le proprietà geometriche dipendenti dagli ID prima della loro rimozione. Il movimento resta nelle quattro tracce Flutter, con riempimento fermo. Il cambio di frame accettato avviene subito. Cambiamenti delle metriche della finestra/VisualViewport durante una conferma applicano il fallback statico. Resize, scroll, tastiera, rotazione, variazioni del frame osservate e interazione durante l'effetto eliminano la copia e mostrano lo stato finale. Le fasi di Modifica e la Shared Axis tra giornate mantengono le proprie opzioni e politiche precedenti.

**Accessibilità e dati.** La copia è inerte, aria-hidden e priva di identità, associazioni dei form e regioni live duplicate. Il focus iniziale segue le chiamate esistenti. Movimento ridotto e API mancanti mantengono il flusso statico. La bozza resta interna al controller fino al salvataggio esplicito, con le rivalidazioni e le protezioni di attivazione esistenti. Nessuna animazione attende il salvataggio o ritarda risultati e comandi.

**Verifiche automatiche effettive.** Suite completa con **644 test superati, 0 falliti, 0 cancellati e 0 saltati**. Aggiunti **8 casi**, 6 sul servizio/CSS e 2 integrazioni applicative. Superati **55 controlli sintattici JS/MJS** e controllo del diff con gestione CRLF. Coperti frame avanti/indietro e ricetta, coordinate originarie della copia, stili derivati dagli ID, variazioni della tastiera durante le conferme, 50 cambi rapidi, pulizia, movimento ridotto e CSS mobile. Integrazioni applicative su focus, bozza/ripresa, assenza di scritture, data mancante, conferma annullata/obsoleta e ridimensionamento del viewport. La prima prova di integrazione è stata interrotta perché i dati di prova contenevano un turno già presente nella giornata scelta e il flusso attendeva correttamente il dialogo di conflitto. Corretta la data della prova su una giornata libera, i casi mirati sono stati ripetuti. DOM/WAAPI e IndexedDB controllati conservano i limiti già documentati.

**Distribuzione.** Cache v43, stesse 33 risorse e strategia esistente. File dell'intervento `AGENTS.md`, Design System, questa specifica, `index.html`, `src/components/manual.js`, `src/services/motion.js`, `styles/motion.css`, `styles/panels.css`, `sw.js`, `tests/motion.test.mjs`, `tests/calendar-selector.test.mjs` e `tests/service-worker.test.mjs`. Modifiche locali precedenti preservate.

**Procedura per le prove specifiche residue.** La prova visiva generale della v43 è approvata. I casi specifici seguenti rimangono aperti quando manca una conferma esplicita. Nessun browser/server dell'app o dispositivo avviato dall'agente. Con dati di prova verificare quanto segue.

1. Inizia da una giornata libera e torna con Indietro dalla prima giornata. Attesi direzioni opposte, data corretta e focus rispettivamente sulla prima tipologia e sulla data iniziale.
2. Aggiungi turni alla bozza, torna alla preparazione e riprendi un periodo compatibile. Attesi dati e campi conservati secondo le regole attuali. Provando un periodo incompatibile, Resta qui ed Esc devono conservare la bozza, Scarta deve applicare soltanto la decisione confermata.
3. Prova data mancante e orari incompleti o in conflitto. Attesi avviso/focus esistenti e nessun passaggio animato alla fase successiva.
4. Su smartphone apri la tastiera, scorri contenuti lunghi, ruota e ridimensiona attraverso 600 px. Attesi frame stabile, campi raggiungibili, assenza di scroll orizzontale e stato finale immediato quando cambia la geometria. Ricontrolla altezza ridotta e safe area.
5. Alterna rapidamente Inizia/Indietro, passa alle giornate adiacenti e interagisci durante l'effetto. Attesi ultima fase valida, una sola copia, comandi utilizzabili e nessun effetto residuo al cambio di pannello.
6. Ripeti in chiaro/scuro, a 320/393/600/1280 px, con movimento ridotto iniziale/dinamico, screen reader e PWA installata/offline. Verifica annunci singoli, focus nativo e fluidità reale. Le prove specifiche aperte della v42 e delle fasi precedenti conservano il proprio stato. Attendere la prova visiva dell'utente.

### 8.14 Editor → Completamento — intervento 3, approvazione visiva v44

**Esito visivo comunicato dall'utente.** Provata la v44, le transizioni Editor → Completamento in Inserimento e Modifica funzionano bene e sono approvate visivamente. Restano aperte le prove specifiche non confermate, comprese focus nativo approfondito, tastiera, rotazione, screen reader, PWA installata e prestazioni misurate. L'approvazione conserva l'ambito della prova comunicata e i risultati automatici mantengono la propria copertura distinta.

**Perimetro e fonte.** Shared Axis X avanti dalla giornata di Inserimento e dall'editor di Modifica al rispettivo riepilogo. Riutilizzato il profilo F-SA X approvato, Flutter animations 2.0.11, commit `bb97da8ec627466fdb45cdd36e2c0e35dee40e9e`. Riletti `SharedAxisTransition`, `_EnterTransition`, `_ExitTransition`, `_FlippedCurveTween` e la durata di `PageTransitionSwitcher`. Restano 300 ms, 30 CSS px, curve Legacy separate e fade 0–30% / 30–100%. [Shared Axis al pin F](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/shared_axis_transition.dart), [PageTransitionSwitcher](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/page_transition_switcher.dart).

**Integrazione.** `manualFinish` ed `editDone` sono spostati dentro i rispettivi corpi delle fasi. Nell'intervento 3 i contenitori dei §8.12–8.13 comprendono quindi anche il completamento, che nelle prime due tappe era esterno. Si riusa `createSharedAxisStepTransition`, con l'adattamento del frame mobile già approvato per Inserimento. Il motore motion e i parametri esistenti conservano il proprio comportamento.

**Esito applicativo.** La cattura staccata precede il coordinatore e resta inutilizzata durante validazione, conferme e salvataggio. Il riepilogo viene mostrato solo nel ramo di successo già esistente, dopo gli eventuali avvisi previsti. L'effetto viene presentato soltanto quando il risultato contiene `completed`, la guardia è corrente e il coordinatore ha rilasciato i comandi. Data selezionata, pulizia della bozza dopo il successo, focus e valore restituito restano responsabilità del flusso applicativo. Nessuna attesa di frame o animazioni viene aggiunta.

**Errori, annullamento e conflitti.** I rami esistenti mantengono l'editor e la proposta utile al nuovo tentativo, con rollback e riallineamento previsti dal codice. Le catture vengono scartate nel finally per qualsiasi esito senza completamento, errore di esecuzione o contesto superato. Conferme e dialoghi conservano la coreografia v41. Un nuovo salvataggio esplicito può completare dopo l'errore. La conferma di scarto o salvataggio continua a produrre il proprio risultato immediatamente secondo il contratto esistente.

**Focus e interruzioni.** Il comando Torna al calendario riceve focus dopo il successo nello stesso punto del flusso precedente, anche con preferenza ridotta o geometria variata. Un'interazione reale termina l'effetto prima di utilizzare i controlli. Il ritorno al calendario resetta il controller e rimuove la copia. Le copie restano inerti e aria-hidden. Movimento ridotto, API mancanti, variazioni del frame/VisualViewport o scroll applicano il risultato statico senza alterare l'esito salvato. Il cambio fra turni e il Ripristino conservano il proprio comportamento.

**Verifiche automatiche effettive.** Suite completa con **655 test superati, 0 falliti, 0 cancellati e 0 saltati**. Superati **55 controlli sintattici JS/MJS** e controllo del diff con gestione CRLF. Controllo statico della gerarchia HTML dei contenitori di completamento positivo. Aggiunti **11 casi di integrazione** per scrittura sospesa, successo e focus immediato in entrambi gli editor, ritorno durante l'effetto, errori con retry, conflitti, annullamento manuale con retry, preferenza ridotta e geometria variata durante il salvataggio. Le prime asserzioni di revisione nella nuova prova manuale sono state corrette per acquisire lo snapshot dopo la normalizzazione iniziale già prevista dall'applicazione. Le prove usano DOM/WAAPI e IndexedDB controllati e conservano i limiti già documentati.

**Distribuzione e file.** Cache v44, stesse 33 risorse, strategia e attivazione differita esistenti. File dell'intervento `AGENTS.md`, Design System, questa specifica, `index.html`, `src/components/manual.js`, `src/components/edit-config.js`, `sw.js`, `tests/calendar-selector.test.mjs` e `tests/service-worker.test.mjs`. Modifiche locali precedenti preservate.

**Procedura per le prove specifiche residue.** La prova visiva generale della v44 è approvata. I casi specifici seguenti rimangono aperti quando manca una conferma esplicita, nel browser, su smartphone e in PWA installata, con dati di prova.

1. In Inserimento compilare una giornata libera, usare Completa e confermare il salvataggio. Attesi riepilogo soltanto dopo successo, Shared Axis X avanti, data coerente e focus su Torna al calendario. Verificare anche Termina sull'ultima giornata.
2. Modificare un turno e salvarlo. Attesi stessa direzione, esito corretto e focus sul ritorno. Usare subito Torna al calendario durante l'effetto. Attesi navigazione e pulizia immediate e dati salvati una sola volta.
3. Annullare la conferma manuale con pulsante ed Esc, poi riprovare. Attesi editor/bozza conservati e animazione di completamento soltanto dopo il nuovo salvataggio riuscito.
4. Con dati di prova verificare errori e conflitti fra istanze. Attesi dialoghi esistenti, riepilogo ancora nascosto e proposta disponibile secondo le regole attuali. Dopo riallineamento il nuovo salvataggio richiede una nuova azione esplicita.
5. Provare tastiera aperta, scroll lungo, rotazione e ridimensionamento durante il salvataggio e l'effetto. Attesi risultato e focus corretti, presentazione statica quando la geometria diventa incoerente e nessuna copia residua.
6. Ripetere nei due temi, a 320/393/600/1280 px e con movimento ridotto. Con screen reader verificare una sola superficie utile e assenza di annunci duplicati. Verificare PWA installata/offline e prestazioni reali. Le prove specifiche non confermate delle v42–v43 e delle altre fasi rimangono aperte. Ogni ulteriore implementazione richiede un nuovo incarico.

### 8.15 Cambio fra turni della giornata — Fade Through dettagli, esito visivo positivo v45

**Esito visivo comunicato dall'utente.** Provata la v45 su smartphone, apertura e transizione dei dettagli del turno sono giudicate buone. Registrato questo esito visivo positivo limitatamente alla prova comunicata. Restano aperte le verifiche specifiche non confermate, comprese focus nativo approfondito, tastiera aperta, rotazione, screen reader, PWA installata, prestazioni misurate e i singoli casi della procedura seguente privi di conferma. I risultati automatici conservano la propria copertura distinta. Cache v45, 33 risorse.

**Perimetro approvato.** Fade Through dei soli `editTimedFields` ed `editChoices`, raccolti in `editDetailsBody` dentro `editDetailsViewport`. Data, descrizione del turno attuale, selettore dei turni ed Elimina/Indietro/Salva conservano aggiornamento immediato e posizione esterna alla regione animata. Il cambio accettato aggiorna subito identità, proposta e stati accessibili. L'esito visivo generale su smartphone è positivo. Le prove specifiche di leggibilità nei casi della procedura restano aperte quando manca una conferma esplicita.

**Fonte riletta e profilo.** Flutter animations 2.0.11, commit `bb97da8ec627466fdb45cdd36e2c0e35dee40e9e`. `FadeThroughTransition`, `_ZoomedFadeIn`, `_FadeOut` in `fade_through_transition.dart`, durata default di `PageTransitionSwitcher` in `page_transition_switcher.dart`. Riutilizzato F-FT del §5.2, 300 ms, fade uscente 0–90 ms con Legacy Accelerate e ingresso 90–300 ms con Legacy Decelerate, scala entrante 0.92→1. Il fill riprende la superficie della card. L'applicazione ai dettagli di record alternativi è la decisione di prodotto Web approvata in questo incarico. [Fade Through al pin F](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/fade_through_transition.dart), [PageTransitionSwitcher](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/page_transition_switcher.dart).

**Accettazione e proposta.** `selectShift` prepara una copia staccata prima del coordinatore solo per una richiesta relativa a un altro ID della stessa giornata, attraverso il selettore interno. Un marcatore locale viene impostato dopo rivalidazione, eventuale scarto confermato e rendering accettato. Il controllo restituito per il focus conserva il contratto esistente e resta distinto dal marcatore di cambio applicato. L'effetto viene presentato soltanto dopo rilascio del coordinatore e verifica della guardia corrente. Il finally scarta ogni cattura inutilizzata. Conferma annullata, Esc, contesto obsoleto, riferimenti rifiutati e riselezione dello stesso ID conservano il flusso statico. Gli ingressi diretti dal calendario, le fasi Preparazione/Editor e il riallineamento dei dati mantengono il proprio contratto.

**Adattamento locale e interruzioni.** `createFadeThroughTransition` aggiunge una modalità editor che riusa le tre tracce F-FT e le protezioni delle copie. La copia conserva il layout flow-root dei dettagli. La modalità calendario mantiene le sue classi e le proprie guardie precedenti. Prima di cattura e presentazione si verifica il focus interno. Posizione, larghezza e scroll del viewport/antenati devono restare coerenti. I dati finali vengono comunque applicati. Variazioni di altezza dei contenuti aggiornano il layout immediatamente, mentre un ResizeObserver temporaneo interrompe eventuali successivi cambi della cornice durante l'effetto. Input, focus nei dettagli, Tab, scroll, resize, VisualViewport e sospensione della pagina rimuovono la presentazione. Movimento ridotto e API mancanti mantengono il risultato statico.

**Coordinamento.** Prima di catturare i dettagli viene annullata una Shared Axis di fase ancora attiva. Indietro e Salva annullano il Fade Through prima di catturare la Shared Axis verso Preparazione o Completamento. `hideSections` cancella anche il movimento dei dettagli per reset, uscita e caricamento di un nuovo contesto. Le copie restano inerti, aria-hidden e ripulite da identità, form, gruppi e live region duplicati. Nessun movimento ritarda salvataggi, focus, risultati o disponibilità dei campi. Persistenza e regole dei turni conservano il comportamento esistente.

**Verifiche automatiche effettive.** Suite completa con **675 test superati, 0 falliti, 0 cancellati e 0 saltati**. Superati anche i **20 casi mirati**, comprendenti 12 casi su servizio/markup e 8 integrazioni applicative, i **55 controlli sintattici JS/MJS** e il controllo del diff con gestione CRLF. Coperti profilo/origine temporale, scala/fade, perimetro HTML, copia inerte, focus prima/dopo cattura, scroll e geometria, 50 sostituzioni del servizio e 20 cambi applicativi, reduced motion, API mancanti e setup parzialmente fallito, ResizeObserver e pulizia. Le integrazioni verificano selettore e focus immediati, giornata intera/orario, proposta pendente, conferma accettata/annullata/Esc/obsoleta, riselezione e cancellazione prima di Indietro/Completamento. I casi preesistenti di rivalidazione e turni scomparsi/ambigui restano parte della suite completa. Corretta una nuova asserzione per rispettare la minuscola del testo esistente «intera giornata». Questi test usano DOM/WAAPI e IndexedDB controllati e conservano i limiti già documentati.

**Distribuzione e file.** Cache v45, stesse 33 risorse, strategia e attivazione differita esistenti. File dell'intervento `AGENTS.md`, Design System, questa specifica, `index.html`, `src/components/edit-config.js`, `src/services/motion.js`, `styles/motion.css`, `sw.js`, `tests/motion.test.mjs`, `tests/calendar-selector.test.mjs` e `tests/service-worker.test.mjs`. Modifiche locali precedenti preservate. Ripristino e altre fasi mantengono il proprio stato.

**Procedura per le verifiche specifiche residue.** La prova visiva generale della v45 su smartphone ha esito positivo comunicato dall'utente. I singoli casi seguenti restano aperti quando manca una conferma specifica. Nessun browser/server dell'app o dispositivo avviato dall'agente. Con dati di prova verificare quanto segue, con priorità a smartphone e PWA installata.

1. Aprire una giornata con almeno due turni e alternarne la selezione. Attesi data, descrizione, selettore e comandi subito aggiornati ed esterni al movimento. Devono sfumare soltanto orari e tipologie. Valutare se il cambio dei dettagli risulta più leggibile senza un'attesa percepita nei comandi.
2. Riselezionare il turno corrente. Attesi campi e proposta conservati, nessuna nuova transizione. Cambiare fra giornata intera e turno orario e provare descrizioni lunghe. Attesi layout finale immediato e fallback statico se la cornice o lo scroll cambiano.
3. Modificare orari o tipologia, scegliere un altro turno e annullare con Resta qui o Esc. Attesi proposta e selezione precedenti conservate e nessun effetto. Confermare lo scarto in un nuovo tentativo. Attesi caricamento del turno rivalidato e transizione soltanto dopo accettazione.
4. Cambiare rapidamente turno, usare Tab/Shift+Tab, toccare un campo e digitare durante l'effetto. Attesi ultima selezione accettata, focus coerente, campi subito utilizzabili e nessuna copia raggiungibile. Verificare anche i browser mobili che mantengono il focus nel campo durante il tocco sul selettore.
5. Durante il movimento usare Indietro e Salva. Attesa pulizia del Fade Through prima della Shared Axis, con i flussi già approvati di proposta, conferme e risultato. Ricontrollare uscita e ritorno contestuale al calendario.
6. Provare tastiera aperta, rotazione, scroll lungo, testo ingrandito e passaggio attraverso 600 px, nei due temi e a 320/393/600/1280 px. Attesi fallback coerenti e assenza di scroll orizzontale o focus nascosto. Verificare reduced motion iniziale/dinamico, screen reader, PWA installata/offline e prestazioni misurate. Le prove specifiche non confermate delle fasi precedenti rimangono aperte. Ogni ulteriore implementazione richiede un nuovo incarico.

### 8.16 Ripristino — robustezza e transizioni, prova visiva aperta

**Perimetro autorizzato.** Correzioni funzionali dei casi di lettura e invalidazione, seguite da Material Fade per comparsa/annullamento dell'anteprima e Shared Axis X anteprima → risultato. Selettore file nativo, lettura, errori, annunci e stato applicativo rimangono immediati. Il risultato viene mostrato solo dopo il completamento dell'importazione. Il catalogo viene aggiornato dal percorso esistente. Approvazioni v41–v45 e prove specifiche residue conservano il proprio stato.

#### Fix funzionali riprodotti prima del motion

Quattro nuovi test sono stati eseguiti sul componente precedente prima delle correzioni, con **4 fallimenti attesi**.

- Lettura valida terminata mentre il coordinatore era occupato, con stato «Lettura del backup…» rimasto visibile dopo lo scarto.
- Uscita e rientro durante una lettura pendente, con comando Ripristina bloccato fino alla conclusione della vecchia lettura.
- Invalidazione durante l'attesa dell'importazione, con risultato obsoleto mostrato al rientro.
- Invalidazione durante il refresh del catalogo, con lo stesso risultato obsoleto.

Le stesse quattro prove sono poi passate prima di aggiungere il motion. `reading` ora identifica la generazione proprietaria. Il reset libera subito la nuova sessione e il finally di una lettura vecchia può liberare soltanto la propria. Una guardia dopo `file.text()` evita anche di avviare l'anteprima di una richiesta già invalidata. Se la lettura corrente viene scartata per coordinatore occupato, lo stato spiega che occorre selezionare nuovamente il file. Errori e messaggi restano immediati.

Dopo importazione e refresh il componente ricontrolla generazione e visibilità prima di mostrare risultato o spostare il focus. Un commit riuscito mantiene i propri effetti sui dati e il refresh del catalogo rimane nel percorso originale. La proposta invalidata viene scartata e nessun secondo import viene avviato automaticamente. Sono aggiunte regressioni per callback vecchia durante una nuova lettura, conferma obsoleta e annullamento del selettore nativo da anteprima/risultato. Le prove confermano anche importazione singola e focus del nuovo contesto conservato.

#### Fonti e porting motion

Riletti i sorgenti Flutter animations 2.0.11, commit `bb97da8ec627466fdb45cdd36e2c0e35dee40e9e`. F-F usa `FadeScaleTransitionConfiguration` e `FadeScaleTransition` in `fade_scale_transition.dart`, ingresso 150 ms, scala 0.80→1 con Legacy Decelerate e opacità lineare 0→1 nei primi 45 ms. L'uscita è sola opacità lineare 1→0 in 75 ms. F-SA X riusa `SharedAxisTransition` e il default 300 ms di `PageTransitionSwitcher`, con 30 CSS px, curve Legacy distinte e fade 90/210 ms. I parametri sono quelli dei §5.1 e §5.4. [Material Fade al pin F](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/fade_scale_transition.dart), [Shared Axis](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/shared_axis_transition.dart), [PageTransitionSwitcher](https://github.com/flutter/packages/blob/bb97da8ec627466fdb45cdd36e2c0e35dee40e9e/packages/animations/lib/src/page_transition_switcher.dart).

`restoreMotionViewport` e `restoreMotionBody` contengono solo anteprima e risultato. Titolo, download, comando persistente, input file e `restoreStatus` rimangono esterni. ID, aria-describedby e ruoli degli annunci conservano il contratto. I wrapper sono flow-root per contenere le geometrie delle copie.

`createMaterialFadeMotion` in `surface-motion.js` riusa le utilità di cancellazione e copia visiva, con la ricetta F-F separata dai profili Material Web. Le tracce d'ingresso hanno origine temporale comune. L'annullamento pulisce subito dati/DOM/focus e l'uscita vive su una copia fissa inerte, aria-hidden e senza identità o associazioni dei form duplicate. La copia non intercetta input. Un annullamento durante l'ingresso usa il fallback immediato. Nuovo file, nuova superficie, interazione, scroll, resize o sospensione rimuovono la copia. L'ingresso osserva le dimensioni di layout, indipendenti dalla scala animata, per interrompere variazioni della cornice. Movimento ridotto, preferenze accessibili e API mancanti mantengono la superficie statica. L'applicazione inline è l'adattamento Web approvato.

#### Shared Axis, geometria e coordinamento

Il passaggio al risultato riusa il servizio delle fasi già presente. L'anteprima è catturata prima del coordinatore, poi la richiesta resta separata dalla presentazione durante conferma, importazione e refresh. Dopo successo e rilascio del coordinatore, il contenuto viene aggiornato immediatamente e il servizio confronta cornice e scroll con la cattura. Il focus sul risultato segue subito il flusso esistente.

**Precisazione rispetto all'analisi preliminare.** Il piano iniziale valutava la cattura dopo il refresh. L'istruzione approvativa richiede il risultato statico quando il catalogo cambia la geometria. La cattura precedente all'operazione consente di rilevare proprio questo spostamento. L'aggiunta delle righe sopra il Ripristino può quindi rendere statico il risultato nel normale utilizzo. La Shared Axis viene presentata quando la cornice rimane coerente, senza compensazioni dello scroll, nuove distanze o attese aggiuntive.

Un metodo di sola presentazione `cancelMotion` interrompe gli effetti prima del selettore nativo, dell'importazione, del collegamento al catalogo e della cattura della navigazione principale da Impostazioni. `leave` pulisce anche stato e generazione nel momento già previsto dal flusso. Il metodo di cancellazione permette di conservare anteprima/dati se una navigazione viene rifiutata. L'annullamento della conferma conserva l'anteprima e non avvia Shared Axis. Il fallimento del refresh dopo commit conserva esito positivo con l'avviso esistente. La presentazione non governa commit, risultati, lock o disponibilità dei comandi.

#### Verifiche automatiche

Suite completa con **697 test superati, 0 falliti, 0 cancellati e 0 saltati**. Superati **22 nuovi casi mirati**, suddivisi in **8 fix/regressioni funzionali**, **10 casi Material Fade** e **4 integrazioni applicative motion**, oltre ai **55 controlli sintattici JS/MJS** e al controllo del diff con gestione CRLF. La copertura nuova è divisa tra fix/regressioni funzionali in `restore-backup-ui.test.mjs`, ricette e interruzioni Material Fade in `surface-motion.test.mjs` e integrazioni applicative motion in `calendar-selector.test.mjs`. Le integrazioni usano i servizi reali con IndexedDB simulato, confermano dati/ID attivo invariati, rinomine, risultato nascosto durante una transazione sospesa, focus, geometria stabile/variata, annullamento, riapertura e uscita. Durante lo sviluppo i fixture nuovi sono stati completati con clone e query del contenitore principale per verificare le copie. Nessun risultato viene attribuito al rendering reale, al motore IndexedDB di un browser o a un dispositivo.

#### Distribuzione e file

Cache v46, stesse 33 risorse, strategie cache-first e attivazione differita esistenti. Nessuna nuova dipendenza runtime. File dell'intervento `AGENTS.md`, Design System, questa specifica, `index.html`, `src/components/restore-backup.js`, `src/services/surface-motion.js`, `src/app.js`, `styles/motion.css`, `sw.js`, `tests/restore-backup-ui.test.mjs`, `tests/surface-motion.test.mjs`, `tests/calendar-selector.test.mjs` e `tests/service-worker.test.mjs`. Modifiche locali precedenti preservate.

#### Prove reali ancora aperte

Nessun browser/server dell'app o dispositivo avviato dall'agente. Con dati di prova e v46 attiva verificare i casi seguenti nei due temi, nel browser, su smartphone e in PWA installata.

1. Aprire il selettore nativo, annullarlo da stato iniziale/anteprima/risultato e riselezionare lo stesso file. Attesi comportamento nativo immediato e contenuto precedente conservato al semplice annullamento della scelta.
2. Scegliere un backup valido con più calendari, rinomine e avvisi. Attesi lettura/annunci immediati, comparsa Material Fade dell'anteprima, focus su Importa e descrizioni accessibili complete. Con backup lungo, il focus/scroll possono richiedere il risultato statico.
3. Annullare l'anteprima. Attesi reset immediato, focus su Ripristina ed eventuale breve uscita visiva priva di input. Riaprire rapidamente e cambiare file durante gli effetti. Attese pulizia delle copie e nessuna coda di movimenti.
4. Annullare la conferma con pulsante ed Esc. Attesa anteprima conservata. Confermare in un nuovo tentativo. Attesi importazione singola, conteggi/nomi effettivi e calendario attivo conservato. Il risultato deve comparire soltanto dopo commit e aggiornamento catalogo o relativo avviso. Quando il catalogo sposta la cornice, atteso risultato statico.
5. Con file di prova voluminoso avviare un'altra operazione durante la lettura e provare uscita/rientro. Attesi stato recuperabile e nuova scelta possibile, senza pubblicazione di letture obsolete. Errori di file/importazione devono consentire il nuovo tentativo secondo il contratto attuale.
6. Usare Tab, tastiera mobile, scroll, rotazione e ridimensionamento a 320/393/600/1280 px. Attesi campi/comandi subito disponibili, focus coerente, assenza di scroll orizzontale o copie residue. Provare movimento ridotto iniziale/dinamico, contrasto forzato e trasparenza ridotta.
7. Con screen reader verificare lettura/importazione, rinomine, avvisi ed esito senza nuove regioni live duplicate. In PWA installata/offline verificare selettore file, risorse coerenti e prestazioni misurate. Le prove specifiche non confermate delle fasi precedenti rimangono aperte. Attendere la verifica visiva dell'utente.

## 9. Strategia di adozione sul Web

- **Riutilizzo ufficiale:** W è il primo candidato per dialoghi, menu, ripple e token, ma dipende dalla propria architettura di Web Components/Lit. Questa fase non aggiunge pacchetti né importa file interni instabili come dipendenze runtime. Trasporre la ricetta con attribuzione/licenza necessaria nel futuro incarico, mantenendo identificato il pin.
- **CSS:** token e stati semplici; keyframe con fase/easing specifici quando riproducono la fonte. Niente `transition: all`, ricette globali o `will-change` permanente.
- **WAAPI:** tracce temporali distinte per Shared Axis e Fade Through; coordinamento locale, cancellazione e pulizia. Usare un'origine temporale comune senza dipendere da timer arbitrari.
- **View Transition API:** eventuale supporto di snapshot e continuità, non una specifica Material. Le animazioni di default del browser non certificano conformità. Rilevare supporto e mantenere fallback; evitare overlay/focus duplicati.
- **Pointer Events:** seguire la posizione durante il drag, poi usare la legge di rilascio del componente. Gestire cattura, pointercancel, scroll annidato, pinch zoom e alternativa da tastiera; nessun blocco globale dello scroll per semplificare un effetto.
- **Physics** richiede equazione, condizioni iniziali, soglia e unità del componente scelto. Il §8.8 porta le formule ufficiali della sheet su RAF con confronto numerico. I futuri componenti fisici richiedono un profilo completo dedicato.

## 10. Accessibilità, interruzioni e conformità

La ricetta ufficiale non sospende i requisiti del prodotto/Web: semantica subito corretta, accessibilità da tastiera, focus stabile, alternativa ai gesti e rispetto di `prefers-reduced-motion` anche quando cambia durante un effetto. Queste sono integrazioni WEB dichiarate; i sorgenti di transizione non forniscono tutti una politica completa per la preferenza Web.

Ogni regione possiede i propri effetti; sostituzione/chiusura invalida le callback obsolete, rimuove gli oggetti temporanei e annulla le animazioni. La conclusione visiva non governa salvataggi o decisioni. Riapertura e inversione devono seguire lo stato attuale del componente; non concatenare animazioni obsolete per finire una coreografia ormai superata. Non assumere che la presenza di AbortController riproduca da sola l'inversione fisica di una molla.

La verifica visiva è a cura dell'utente: controllare pin/parametri, timeline, direzioni, stacking, input rapido, focus, annuncio singolo, preferenza ridotta, fallback e regressioni. Il confronto manuale valuta fedeltà e compatibilità, non cerca valori alternativi per tentativi. Le verifiche automatiche richiedono un incarico esplicito: quello conclusivo della 9.9.5a è registrato al §8.4, quello della 9.9.6 al §8.5. Non autorizzano prove browser locali o fasi successive.

## 11. Informazioni mancanti e approvazioni

- Le pagine interattive M3 non sono state recuperate integralmente; non è stata verificata una ricetta Shared Axis Expressive specifica equivalente a F-SA.
- Le versioni dei rami correnti sono fissate per commit; non vengono presentate come ultima release stabile. F 2.0.11 è deliberatamente un riferimento storico riproducibile e viene distinto da F-current.
- La politica Web di movimento ridotto, le conversioni delle unità e la gestione delle copie DOM non sono prescritte dai widget Flutter: sono adattamenti espliciti.
- Non sono disponibili in questo documento un profilo progress completo o una ricetta universale M3 per `<details>`, FLIP o Semantic Zoom. Il ripple ha tracce JS e CSS versionate; il porting deve conservarne insieme il ciclo di pressione e le geometrie dipendenti dal controllo.
- Per sheet/physics occorre fissare l'intero binding del componente e la legge di rilascio prima del porting; i token da soli non autorizzano a costruire una molla personalizzata.
- **Chiuso:** porting 9.9.5a con retarget Web documentato, approvazione visiva dell'utente e validazione tecnica positiva. Restano da approvare scelta globale Expressive/Standard, successive migrazioni W-D/W-M e profili mancanti. L'adozione normativa è vincolante, ma non autorizza modifiche applicative fuori dagli incarichi approvati.

Ogni futuro intervento deve annotare profilo scelto, pin, parametri importati, adattamenti e risultato manuale. Un aggiornamento della fonte richiede una revisione delle differenze, non l'aggiornamento automatico di numeri isolati.

### Account — Fade Through F-FT (v60)

Cambio fra destinazione Account e calendario tramite `createFadeThroughTransition`, profilo F-FT §5.2 già fissato (Flutter animations 2.0.11): 300 ms, uscita 90 ms, ingresso 210 ms, scala 0.92→1, curve Legacy Accelerate/Decelerate. Nessun nuovo parametro temporale. Viewport comune, annullamento delle animazioni interne prima dell'ingresso, password ed email svuotate prima della copia uscente Account. Aggiornamenti interni di stato non animati. Fallback statico e reduced motion delegati al servizio esistente. Verifica visiva, geometria desktop/mobile, focus, tastiera e interruzioni ancora da collaudare; nessuna approvazione visiva implicita.
