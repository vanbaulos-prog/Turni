# TURNI — Specifica normativa di adozione del Material Motion System

## 1. Autorità e stato della Fase 9.9.4a

Material Motion è lo standard normativo di TURNI. Questo documento formalizza l'adozione di specifiche e implementazioni ufficiali, senza definire un sistema di movimento alternativo. Si applica retroattivamente agli effetti esistenti e a ogni nuova animazione, transizione, gesture o cambiamento di stato.

**Obbligatorio:** identificare il pattern/componente ufficiale, consultarne la specifica, recuperarne parametri e coreografia, implementarli fedelmente sul Web e verificarne la conformità. Non sostituire parametri disponibili con tentativi empirici. Se la specifica è incompleta, usare l'implementazione ufficiale più pertinente. Una soluzione personalizzata è proponibile solo se mancano riferimenti ufficiali adeguati, con motivazione e approvazione dell'utente.

Gerarchia: **M3/M3 Expressive → Material Motion System → implementazioni ufficiali Web/Android/Flutter → UX in Motion complementare → adattamenti Web necessari e dichiarati**. La gerarchia non autorizza a ricavare una ricetta ibrida: per ogni ricetta scegliere una generazione e un'implementazione completa. Una specifica superiore pertinente prevale; un'implementazione precedente può colmare un caso non definito completamente dalle fonti superiori, con motivazione esplicita.

Le sigle usate sono: **SPEC** (specifica ufficiale), **IMPL** (comportamento di un'implementazione ufficiale versionata), **WEB** (adattamento tecnico dichiarato), **DECISIONE** (scelta del prodotto non determinata dalla fonte, da approvare). Un default IMPL non è un obbligo universale di Material.

La prima versione 9.9.5 è superata dalla correzione **9.9.5a, chiusa** dopo approvazione visiva e validazione tecnica; il porting F-SA X al §8.3 resta invariato. Il Fade Through principale della **9.9.6** è approvato visivamente, con verifiche reali residue e chiusura complessiva sospesa (§8.5). Viste, capsule, tipografia (§8.6) e Shared Axis X temporale (§8.7) hanno approvazione visiva positiva. L'incarico successivo autorizza le sole fasi A–C, documentazione, sheet mobile del giorno e blur modale condiviso (§8.8). Cache corrente **v36**, 30 risorse. Le prove reali non confermate restano aperte.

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

La famiglia non assegna da sola una durata al componente: usare il binding della sua implementazione. Il token locale TURNI chiamato `medium` vale oggi 200 ms: il nome non corrisponde alla famiglia ufficiale M3. I 160 ms locali non sono un token di questa scala. Sono debito di allineamento, non nuovi valori normativi approvati.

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

La fonte distingue esplicitamente la specifica descrittiva (crescita da 0%) dal suo adattamento Web (da 35% per evitare testi visibili fuori dal contenitore). Questa differenza va mantenuta etichettata **IMPL/WEB**, non nascosta. `dialog.ts` annulla gli effetti precedenti, cattura i rifiuti intenzionali e offre `quick`; non equivale da solo al rilevamento automatico della preferenza ridotta. Il porting dovrà preservare il servizio dialoghi/focus di TURNI: la sua eventuale chiusura animata richiede incarico specifico e non autorizza modifiche alle decisioni applicative.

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
| Dialoghi e ICS | W-D | Tracce multiple §5.5 | Porting della superficie e dello scrim preservando semantica e servizio esistente; 160 ms/8 px/0.98 attuali da riesaminare |
| Menu azioni | W-M, solo se superficie è un menu | Timeline 500/150 ms, voci scaglionate | La variante mobile presentata come sheet segue C; non applicare un menu alla sheet soltanto perché i comandi coincidono |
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

**Approvazione registrata.** L'utente conferma l'esito visivo positivo della Shared Axis X temporale. L'approvazione riguarda la resa visiva osservata. Restano aperte le prove reali specifiche elencate ai §8.5–8.7 che non hanno una conferma esplicita, comprese screen reader, contrasto forzato, tastiera mobile, aggiornamento/offline PWA e preferenze dinamiche.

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

**Scelta visiva del prodotto.** `blur(2px)` iniziale, ancora da approvare visivamente, su `.day-detail-sheet::backdrop`, `.calendar-toolbar-sheet::backdrop` e `.app-dialog::backdrop`, inclusa l'esportazione ICS. Il valore appartiene alla scelta dell'utente. Il blur è statico. La sola opacità del backdrop della sheet segue la molla DefaultEffects. Restano la tinta `--scrim` e le superfici opache del Design System. I menu desktop, i contenuti inline e i controlli nativi conservano la presentazione precedente.

Il blur storico è rintracciabile in `styles/dialog.css` al commit `853950d41c88752372ff4ebbbf760140a1178668`, con rimozione in `344f37dbf773ff212952c9e2ba2c0db89e2a9ef3`. La nuova implementazione recupera il valore 2 px richiesto, integrandolo nella palette corrente.

`backdrop-filter` e il prefisso WebKit mantengono lo scrim esistente come fallback quando il filtro manca. `prefers-reduced-transparency`, dove riconosciuto, usa uno sfondo opaco del tema e rimuove il filtro. Contrasto forzato usa Canvas/CanvasText, backdrop opaco e bordo riconoscibile. La precedenza dei selettori coperti conserva un solo backdrop visibile anche in questi casi. Un osservatore delle sole modali individuate segue l'ordine reale delle aperture e rende trasparenti i backdrop sottostanti. Un browser privo di MutationObserver mantiene i normali backdrop nativi, con possibile sovrapposizione delle tinte. L'osservatore gestisce anche rimozione e riapertura di una modale.

`styles/base.css` dichiara gli stessi token `--bg` e `--scrim` su root e sui tre backdrop modali, nei due temi, per conservare i colori anche nei browser precedenti all'ereditarietà di `::backdrop`. Il token animato dell'opacità usa invece il fallback statico 1 quando tale ereditarietà manca. Il filtro rimane dichiarato con valore letterale 2 px e prefisso WebKit. Compatibilità effettiva, soprattutto sulle versioni precedenti di Safari, e prestazioni richiedono prova reale. [MDN backdrop-filter](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/backdrop-filter), [Safari 18 e filtro senza prefisso](https://webkit.org/blog/15865/webkit-features-in-safari-18-0/), [Ereditarietà del backdrop](https://developer.chrome.com/blog/css-backdrop-inheritance), [Preferenza di trasparenza ridotta](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-transparency).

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

Le prove numeriche e i doppi DOM/IndexedDB non certificano la resa nativa Android, il rendering Web, il focus del browser, annunci screen reader o prestazioni del blur. Nessun server, browser o dispositivo è stato avviato dall'agente. L'approvazione visiva di questo intervento è pendente.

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

**Stato.** Implementazione circoscritta alle fasi A–C. Verifica visiva richiesta all'utente prima di altre fasi.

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
