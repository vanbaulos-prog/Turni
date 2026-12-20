# Istruzioni per lo sviluppo di TURNI

## Fonte progettuale

Prima di intervenire su interfaccia, componenti, responsive, accessibilità o interazioni, leggere obbligatoriamente [docs/design-system.md](docs/design-system.md) e [docs/motion-specification.md](docs/motion-specification.md). Rispettare le regole obbligatorie di entrambi: la seconda è la fonte normativa del movimento e prevale sulle precedenti scelte locali di motion.

TURNI adotta Material Design 3, Material 3 Expressive e Material Motion System come standard normativo. Continuità spaziale, manipolazione diretta e qualità dell'esperienza sono obiettivi del prodotto; non escludere un comportamento soltanto perché l'app è utilitaria o funziona già senza animazioni.

## Obbligo di conformità Material Motion

Per ogni animazione, transizione, gesture o cambiamento di stato, esistente o futuro, è obbligatorio:

1. Identificare il pattern o componente Material ufficiale corrispondente.
2. Consultare la relativa specifica secondo la gerarchia di `docs/motion-specification.md`.
3. Recuperare parametri e coreografia ufficiali, registrando versione/commit, file e simboli disponibili.
4. Implementare fedelmente il comportamento sul Web, distinguendo specifica, implementazione ufficiale, adattamento tecnico e decisione del prodotto.
5. Verificare la conformità secondo la modalità autorizzata dall'utente, attualmente esclusivamente manuale a suo carico.

È vietato reinventare comportamenti già definiti o sostituire arbitrariamente parametri ufficiali disponibili con valori empirici. Non mescolare generazioni, durate, curve o soglie di implementazioni diverse. In assenza di specifica completa, utilizzare l'implementazione ufficiale più pertinente e documentare gli adattamenti Web. Solo quando mancano riferimenti ufficiali adeguati si può proporre una soluzione personalizzata, con motivazione e approvazione dell'utente.

Le regole sono retroattive: le approvazioni precedenti non certificano la conformità dei parametri esistenti. La prima versione 9.9.5 è stata superata dalla correzione 9.9.5a, approvata visivamente dall'utente e chiusa dopo validazione tecnica (447 test superati); gli esiti e i limiti sono nella specifica. Il Fade Through principale della 9.9.6 è approvato visivamente; le verifiche manuali specifiche ancora aperte impediscono la chiusura complessiva documentata (§8.5).

## Regole operative

- Distinguere stato implementato, regole obbligatorie, raccomandazioni, direzione futura approvata e decisioni aperte secondo il Design System. La roadmap non autorizza automaticamente un'implementazione.
- Mantenere HTML, CSS e JavaScript vanilla; procedere incrementalmente e riutilizzare token, componenti e servizi esistenti prima di duplicarli. Nessuna riscrittura generale. Nuove dipendenze richiedono una motivazione concreta e approvazione nel relativo incarico.
- Separare presentazione e logica applicativa. Le animazioni devono essere interrompibili e progressive; dati, salvataggi e disponibilità dei comandi non devono dipendere dal loro completamento.
- Integrare semantica, focus, tastiera, alternative alle gesture e movimento ridotto. Preservare l'ergonomia dell'editor mobile approvato nella Fase 9.8.2c.
- Preservare modifiche locali e dati dell'utente. Rispettare il perimetro autorizzato dell'incarico; non interpretare queste istruzioni come permesso di modificare persistenza, Service Worker, Git o funzionalità estranee.
- Per una modifica funzionale, eseguire verifiche proporzionate e i controlli richiesti dall'incarico. Per documentazione soltanto, verificare coerenza, riferimenti e differenze senza aggiungere test applicativi.
- Dalla Fase 9.9.4 le verifiche sono manuali a cura dell'utente: non eseguire test automatici, non avviare server/browser o automazioni grafiche, non simulare dispositivi e non richiedere autorizzazioni per queste operazioni. Mantenere coerenti i test interessati senza eseguirli e fornire passi manuali con risultati attesi. Questa indicazione prevale sulla regola generale di verifica fino a nuova istruzione dell'utente.
- Eccezione esplicita conclusiva della 9.9.5a: l'utente ha autorizzato suite automatica completa, verifiche tecniche e registrazione degli esiti dopo approvazione visiva. Eseguiti 447 test, inclusi 30 casi motion con oggetti DOM/WAAPI controllati. Questa autorizzazione riguarda la validazione conclusa, non l'avvio di browser/server o lo sviluppo della 9.9.6; per incarichi futuri rispettare le nuove istruzioni dell'utente.
- Incarico esplicito 9.9.6: autorizzati implementazione Fade Through secondo il piano approvato, test mirati, suite completa e aggiornamento della documentazione. Risultati e verifiche visive ancora aperte in `docs/motion-specification.md`, §8.5. Nessun browser/server avviato per questo incarico. Fermarsi per la verifica visiva; non proseguire, creare branch, commit o push.
- Incarico successivo esplicito: autorizzati tipografia/spunte, capsule nei soli gruppi Tema/Vista come adattamento Web dei Material Web Tabs e Fade Through locale delle viste, con test pertinenti e suite completa. Conservare radio nativi, Shared Axis X, percorsi contestuali e bozze; documentare prove reali residue e fermarsi per la verifica visiva. Nessun commit/push né altro intervento autorizzato.
- Nuovo incarico fasi 0–1: registrare l'approvazione visiva positiva di viste/capsula/tipografia (§8.6), lasciando aperte le prove reali non confermate, anche della 9.9.6; implementare solo Shared Axis X per precedente/successivo in Mese/Settimana/Elenco. Autorizzati test pertinenti, suite completa, documentazione e cache. Editor e animazioni approvate invariati; nessuna sheet, dialogo, menu o altra fase, nessun branch/commit/push. Fermarsi per la verifica visiva della navigazione temporale.
- Incarico successivo A–C, §8.8 della specifica motion. Registrare l'approvazione visiva della navigazione temporale, conservando aperte le prove reali non confermate. Autorizzati apertura/chiusura della sola sheet mobile del giorno con profilo AndroidX versionato, blur condiviso iniziale 2 px sui backdrop modali individuati, fallback/accessibilità, test pertinenti e suite completa, documentazione e cache. Dettaglio inline desktop, coreografia dei dialoghi generali, editor, bozze e percorsi contestuali conservati. Fermarsi per verifica visiva, senza altre fasi, branch, commit o push.
- Nella Fase 9.9.4a è autorizzata la consultazione online delle fonti ufficiali e dei relativi repository; resta vietato avviare server/browser locali per verificare l'app. Le verifiche manuali servono a controllare fedeltà, compatibilità, accessibilità, reattività e regressioni, senza tuning per tentativi di parametri già definiti dalle fonti.
- Nel resoconto distinguere prove eseguite, copertura automatica e verifiche ancora necessarie su browser/dispositivo. Non dichiarare verificato ciò che è soltanto descritto o simulato.
- Quando un'implementazione cambia un contratto progettuale, aggiornare il Design System nello stesso intervento autorizzato. Esplicitare le divergenze e le decisioni aperte senza duplicare qui la specifica.

## Approvazioni

La Fase 9.9.2 autorizza esclusivamente la documentazione. Qualsiasi implementazione successiva richiede un nuovo incarico o approvazione esplicita. Ogni tappa della roadmap deve poter essere implementata, verificata e approvata separatamente.
