# Guida utente di Turni

Questa guida descrive le funzioni attualmente disponibili in Turni. L’interfaccia può variare leggermente in base allo schermo e al tema scelto.

## 1. Benvenuto in Turni

Turni è un calendario personale per organizzare i turni di lavoro. Permette di vedere gli impegni mese per mese, registrare turni per giornata intera o con orari, e associare a ciascun turno una tipologia con sigla, descrizione e colore.

L’applicazione aiuta a tenere in un unico calendario i giorni di lavoro e le relative informazioni. I dati sono conservati nel browser del dispositivo in uso.

## 2. Il calendario

### Leggere il mese

La schermata iniziale mostra un mese alla volta. Ogni casella rappresenta un giorno; le sigle colorate indicano le tipologie associate a quella giornata. Per i turni con orario, il dettaglio della giornata mostra anche l’intervallo.

### Spostarsi tra i mesi

Usa i pulsanti con le frecce ai lati del nome del mese:

1. Premi la freccia a sinistra per visualizzare il mese precedente.
2. Premi la freccia a destra per visualizzare il mese successivo.

Quando cambi mese, viene selezionato il primo giorno del mese; se il mese visualizzato è quello corrente, viene selezionato il giorno di oggi.

### Selezionare una giornata

Seleziona una casella del calendario. Sotto al calendario trovi la data selezionata e il dettaglio dei turni: sigla, descrizione e, quando presente, orario di inizio e fine. Se la giornata non contiene turni, compare il messaggio “Nessun turno inserito.”

## 3. Inserimento dei turni

### Avviare un inserimento

1. Premi **＋ Inserisci nuovi turni**.
2. Scegli la **Data di inizio**.
3. Premi **Inizia**.
4. Per ciascun giorno mostrato, scegli una tipologia e il tipo di inserimento.
5. Premi **Avanti** per proseguire. L’inserimento parte dalla data scelta e arriva fino all’ultimo giorno dello stesso mese.

Per lasciare l’inserimento senza salvare, usa **Esci senza salvare** e conferma l’uscita. Il pulsante **Annulla** nella schermata iniziale riporta al calendario.

### Inserire un turno per l’intera giornata

Per una giornata senza orari:

1. Seleziona **Intera giornata**.
2. Scegli una tipologia.
3. Premi **Avanti** per passare al giorno successivo oppure **Termina** nell’ultimo giorno del percorso.

Il turno viene salvato quando completi l’inserimento. Se usi **Completa inserimento** prima della fine del mese, puoi salvare i turni inseriti fino a quel momento; l’app chiede conferma.

### Inserire un turno con orari

1. Seleziona **Da ora a ora**.
2. Inserisci l’ora di inizio e quella di fine.
3. Scegli una tipologia.
4. Premi **Aggiungi turno a questo giorno**. Il turno viene aggiunto alla bozza della giornata.
5. Per inserire un altro turno orario nello stesso giorno, ripeti la scelta di orari e tipologia e premi di nuovo il pulsante.
6. Premi **Avanti** o completa l’inserimento per salvare.

Se l’ora di fine è precedente a quella di inizio, il turno termina il giorno successivo. Orari uguali e durate pari o superiori a 24 ore non sono validi.

È possibile inserire più turni orari nella stessa giornata se i loro intervalli non si sovrappongono. I turni consecutivi sono consentiti. Un turno **Intera giornata** non può convivere con un altro turno nella stessa data. L’app controlla anche i conflitti con turni notturni che attraversano le date adiacenti e conserva la bozza se rileva un conflitto.

## 4. Gestione delle tipologie

Una tipologia descrive una categoria di turno. È composta da:

- una **sigla**, mostrata nel calendario;
- una **descrizione**, mostrata nel dettaglio della giornata;
- un **colore**, scelto per riconoscere rapidamente la tipologia.

### Creare una tipologia

1. Premi **⚙ Configura turnistica**.
2. Inserisci una sigla e una descrizione.
3. Scegli il colore.
4. Premi **Aggiungi turno**.

Sigla e descrizione sono obbligatorie. La sigla può avere al massimo 12 caratteri e non può duplicare, ignorando maiuscole e minuscole, quella di un’altra tipologia attiva. Le tipologie archiviate possono avere la stessa sigla. La descrizione può avere al massimo 80 caratteri.

### Modificare, archiviare o riattivare una tipologia

Nell’elenco delle tipologie attive premi **Modifica** per caricare sigla, descrizione e colore nel modulo. Se la tipologia non è mai stata usata nei turni, la modifica mantiene lo stesso ID. Se è già stata usata, l’app chiede conferma, archivia la versione esistente e crea una nuova versione attiva. I turni salvati continuano a usare la versione originale, con sigla, descrizione e colore invariati.

Una tipologia attiva mai usata in un turno mostra **Modifica** ed **Elimina**. L’eliminazione definitiva richiede conferma. Una tipologia associata anche a un solo turno non può essere eliminata: mostra **Modifica** e **Archivia**. Archiviandola, non sarà più disponibile per i nuovi inserimenti, ma resterà visibile nei turni storici.

Le tipologie archiviate appaiono in una sezione separata e possono essere riportate tra quelle attive con **Riattiva**. La riattivazione non è consentita se esiste già una tipologia attiva con la stessa sigla. Le tipologie archiviate non si possono eliminare né modificare direttamente.

Le tipologie archiviate non compaiono nelle nuove assegnazioni. Se un turno storico usa una tipologia archiviata, la schermata **Modifica turni** la mostra come tipologia corrente e consente di modificare gli orari senza cambiare l’associazione. Per assegnare un’altra tipologia, scegli una voce attiva.

### Modificare o eliminare un singolo turno

Apri **Modifica turni**, seleziona la giornata e poi il turno desiderato. Per i turni orari puoi cambiare inizio e fine; l’app controlla la validità dell’intervallo e impedisce sovrapposizioni. Premi **Salva modifica** per applicare le modifiche.

Per rimuovere soltanto la voce selezionata, premi **Elimina turno selezionato** e conferma. Gli altri turni della giornata restano invariati. Se era l’unico turno, la giornata viene rimossa dai dati. Annullando la conferma non viene salvato nulla.

## 5. Salvataggio dei dati

Turni conserva i dati nel browser del dispositivo: usa IndexedDB quando disponibile e mantiene anche una copia LocalStorage per compatibilità e recupero. Se IndexedDB non è utilizzabile, l’app può ricorrere a LocalStorage e mostrare un avviso.

I dati non sono sincronizzati automaticamente con altri dispositivi o browser. Per ritrovare il calendario, usa lo stesso dispositivo, lo stesso browser e lo stesso profilo. La cancellazione dei dati del sito o del browser può rimuovere le copie salvate. Attualmente l’app non offre una funzione per esportare o trasferire il calendario: prima di cancellare i dati del browser o cambiare dispositivo, considera che potresti non poterli recuperare.

Se compare un messaggio che segnala un problema di caricamento, salvataggio o dati discordanti, non cancellare i dati del browser per tentare di risolverlo: l’app può bloccare le operazioni per evitare di sovrascrivere informazioni esistenti.

## 6. Domande frequenti

### Posso inserire più turni nello stesso giorno?

Sì, puoi inserire più turni con orari. Non puoi combinare turni orari e turni per l’intera giornata nella stessa data.

### Posso correggere o eliminare un turno già salvato?

Sì. Dalla schermata **Modifica turni** seleziona la giornata e il turno. Puoi cambiare tipologia e, per i turni orari, gli orari; puoi anche eliminare la singola voce dopo aver confermato.

### Posso inserire un turno che finisce il giorno dopo?

Sì. Se l’ora di fine è precedente all’ora di inizio, Turni considera la fine nel giorno successivo. La durata deve restare inferiore a 24 ore.

### Posso usare Turni su un altro dispositivo?

Il calendario viene conservato nel browser del dispositivo corrente e non si sincronizza automaticamente. Un altro dispositivo o browser avrà una propria copia.

### Posso eliminare una tipologia?

Puoi eliminare definitivamente una tipologia attiva solo se non è mai stata usata. Se è stata assegnata ad almeno un turno, puoi archiviarla: resterà disponibile per lo storico e potrai riattivarla in seguito.

### Perché vedo un avviso dopo un salvataggio?

L’app può aver salvato i dati in un archivio alternativo o aver rilevato un problema con una copia di recupero. Leggi il messaggio mostrato. Se segnala dati discordanti o operazioni bloccate, evita di cancellare i dati del browser.

## 7. Cronologia aggiornamenti

- **9 dicembre 2026** — Prima stesura: calendario, inserimento, tipologie, salvataggio e limiti attuali documentati sulla base del comportamento verificato nell’applicazione.
- **9 dicembre 2026** — Aggiornata la guida per la modifica e cancellazione dei singoli turni, i turni notturni e il controllo delle sovrapposizioni; aggiunte le istruzioni per archiviare, riattivare e versionare le tipologie.
