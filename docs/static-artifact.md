# Artefatto statico — client cloud di sviluppo

## Stato e perimetro

Procedura locale pronta per un progetto **Cloudflare Pages separato**, senza pubblicazioni o modifiche al progetto Supabase e a GitHub Pages. Origine prevista `https://turni-cloud-dev.pages.dev/`; il nome va ancora verificato. Il callback previsto è `https://turni-cloud-dev.pages.dev/recovery/`.

Il codice applicativo viene copiato senza trasformazioni. L'invio email resta bloccato: la build richiede `turni-recovery-redirect` vuoto e rifiuta una sorgente che lo abiliti. La configurazione pubblica del client, già esistente, è necessaria; chiavi amministrative, JWT, password, configurazioni locali e fixture non fanno parte dell'artefatto. Nessuna nuova dipendenza npm.

## Build riproducibile

Comando dalla radice del repository:

```powershell
node scripts/build-static.mjs
```

Output fisso **`dist-pages/`**, ignorato da Git. Nessun parametro per cambiare directory di output. La procedura deriva la radice dalla propria posizione, non dalla directory corrente del terminale. Non importa né esegue app, Service Worker o codice Auth e non effettua richieste di rete.

Lo script legge staticamente il grafo degli ingressi `index.html` e `recovery/index.html`: risorse HTML, CSS, import JavaScript locali statici/dinamici letterali e `new URL(..., import.meta.url)` del modello già utilizzato nel repository, icone del manifest e registrazione del worker. Copia soltanto i file raggiungibili nelle radici pubbliche consentite. I collegamenti di navigazione sono verificati separatamente e non fanno inizializzare l'app nel grafo del callback.

Un riferimento non supportato/non risolvibile, un file mancante o con maiuscole diverse, symlink/junction, percorso privato o pattern concreto di credenziale privata interrompe la build. Il controllo dei pattern non sostituisce la revisione dei file client prima di una pubblicazione. Non viene risolto JavaScript arbitrario: forme nuove di caricamento richiedono un aggiornamento esplicito dello scanner, non una copia indiscriminata del repository.

## Contenuto e controlli statici incorporati

- Documento principale, manifest, worker e grafo completo dei moduli/CSS/icone effettivamente referenziati.
- Callback autonomo `/recovery/`, boot e dipendenze, senza provider ordinario o persistenza dei calendari nel suo grafo.
- `404.html` reale alla radice, derivato da `scripts/static/404.html`, senza script, redirect automatici o inizializzazione Auth. Il ritorno usa `/` e il foglio CSS `/styles/base.css`, risolti sulla radice del nuovo hosting.
- `_headers`, derivato dal template `scripts/static/_headers`, con `Cache-Control: no-store` e `Referrer-Policy: no-referrer` per `/recovery` e `/recovery/*`.
- Nessun test, documento interno, migrazione, configurazione Supabase/CLI, file `.env`, `.git`, `.vs`, server locale o pagina diagnostica. `icons/icon.svg`, attualmente non referenziata, non viene copiata.

Il manifest deve risolvere `start_url` e `scope` alla radice `/`. Il worker deve registrarsi come `/sw.js`, con documento canonico `/` e alias `/index.html`, corrispondenti al file fisico `index.html`. Dalla v64 il precache usa `/`, evitando il redirect Pages: lo scanner mappa entrambe le route al medesimo file. Il precache deve coincidere esattamente con il grafo principale, senza duplicati; il worker stesso è il file di registrazione e non una risorsa del proprio precache. Il callback è un documento reale `recovery/index.html`, raggiungibile direttamente, e rimane fuori dal precache.

Gli URL vengono risolti su un'origine sintetica HTTPS alla radice: `./`, `../` e `/...` vengono verificati senza fissare il nome finale Pages. Il codice non deve dipendere dal precedente prefisso di pubblicazione GitHub Pages. Questi sono controlli di percorsi/risorse, **non controlli sintattici JavaScript o prove browser**.

La presenza di `404.html` disabilita il fallback SPA automatico di Cloudflare Pages per i percorsi mancanti. Non viene generato `_redirects`: un percorso inesistente non deve diventare silenziosamente il documento principale o il callback. Gli header sono configurazione per il futuro hosting e non vengono applicati dalla build locale. [Cloudflare: percorsi e 404](https://developers.cloudflare.com/pages/configuration/serving-pages/), [header degli asset statici](https://developers.cloudflare.com/pages/configuration/headers/).

## Protezione dell'output

La build raccoglie e valida prima tutte le risorse. Scrive poi in una directory temporanea nello stesso workspace e sostituisce l'output soltanto quando completo. I file emessi hanno contenuti deterministici per gli stessi input, senza timestamp o identificatori casuali dentro l'artefatto. Non esegue minificazione, bundling o modifica dei file applicativi.

Il record `.dist-pages-owner.json`, **esterno all'output e ignorato da Git**, identifica la directory generata. Un `dist-pages/` preesistente senza quel record, un record inatteso o una directory collegata altrove vengono rifiutati, senza cancellazione automatica. Le directory tecniche `.dist-pages-stage-*` e `.dist-pages-backup-*` sono anch'esse ignorate; la rimozione è limitata a directory reali verificate dentro il workspace. Non vengono rimossi dati dell'applicazione o altri percorsi.

Su errore di raccolta il precedente artefatto resta disponibile; il comando termina con errore e non va usato per pubblicare un output precedente come se fosse appena ricostruito. In caso di directory/record inatteso occorre esaminarli prima di qualsiasi intervento manuale.

## Valori per il futuro progetto Cloudflare Pages

| Campo | Valore |
| --- | --- |
| Repository | `vanbaulos-prog/Turni` |
| Branch di pubblicazione del progetto separato | `5.-feature/sviluppo-cloud` |
| Framework preset | None |
| Root directory | Radice del repository, campo vuoto |
| Build command | `node scripts/build-static.mjs` |
| Build output directory | `dist-pages` |
| Dominio previsto | `turni-cloud-dev.pages.dev`, disponibilità da confermare |

Non scegliere `main` e non cambiare le impostazioni del progetto GitHub Pages esistente. La denominazione “Production branch” nel nuovo progetto Pages identifica solo il ramo stabile **di quell'ambiente di sviluppo**. Nessuna variabile segreta serve alla build. La procedura usa esclusivamente le API standard di Node.js; non richiede `npm install`. [Cloudflare: siti HTML statici](https://developers.cloudflare.com/pages/framework-guides/deploy-anything/), [selezione del branch](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/).

La futura integrazione Git pubblicherà solo contenuti committati e presenti sul branch remoto. Le modifiche locali attuali non vi arrivano automaticamente. Commit/push, creazione progetto e deploy richiedono incarichi successivi; nessuna di queste operazioni è stata effettuata qui.

## Test ed esito riferito dall'utente

`tests/static-artifact.test.mjs`: 16 casi per composizione e byte invariati, esclusioni, build ripetuta/pulizia dei residui, protezione di output e ownership non riconosciuti, file mancanti, import dinamici irrisolvibili, percorsi privati, credenziali sintetiche accidentali, scope manifest, precache, documento worker, blocco email, isolamento callback, maiuscole dei percorsi e 404/header.

I test costruiscono copie sintetiche in directory temporanee e non modificano l'output reale o i dati dell'app. **Non eseguiti dall'assistente.** Nessun controllo sintattico, server o browser avviato.

L'utente ha comunicato l'esito della suite completa con `node --test`: **1026/1026 superati**, 0 falliti, 0 cancellati, 0 saltati, 0 todo, durata **52997.1987 ms**. Nessun riepilogo distinto dei soli test mirati comunicato. Le verifiche sull'URL pubblico elencate sotto rimangono aperte; l'artefatto non è stato pubblicato e l'invio email resta bloccato.

Test mirati:

```powershell
node --test tests/static-artifact.test.mjs
```

Suite completa secondo il comando abituale dell'utente:

```powershell
node --test
```

## Controlli da fare sull'URL pubblico dopo autorizzazione al deploy

1. `/` serve il client di sviluppo, con `turni-recovery-redirect` ancora vuoto e invio bloccato. Verificare che non sia il sito GitHub Pages attuale.
2. `/recovery/` serve il documento autonomo. Senza verifier deve mostrare il percorso per richiedere un nuovo link, senza inizializzare l'app. Verificare anche la canonicalizzazione di `/recovery` e `/recovery/index.html`, conservazione della query e assenza di redirect alla versione pubblicata.
3. Un percorso inesistente restituisce **HTTP 404** con il documento dedicato, non HTTP 200 con la home. Verificare che il link di ritorno resti sulla nuova origine.
4. Moduli e CSS rispondono con MIME corretti, senza fallback HTML. Verificare anche le dipendenze dinamiche dell'app e del callback su hosting Linux, sensibile alle maiuscole.
5. Controllare gli header effettivi del callback e dei redirect. Le regole `_headers` non certificano la risposta finale del CDN e i redirect possono avere precedenza sugli header.
6. Manifest e registrazione del worker risolvono `/`; confrontare le 54 risorse del precache v64 e verificare aggiornamento differito e fallback offline della sola shell. Online prevale la rete senza riscrivere la shell installata (piano cloud §23). Callback e Auth non devono essere intercettati o memorizzati come risposte private. Il recupero richiede rete.
7. Solo in incarico successivo: configurazione Supabase, eventuale abilitazione invio e prova reale con account sintetici. Restano da provare browser/Android/PWA installata, storage per scheda, link su altri dispositivi, focus e screen reader. L'origine e lo scope corretti non garantiscono che il client email riapra il contesto con il verifier.

Nessun test di questa procedura locale certifica questi risultati HTTP, PWA o Supabase reali.
