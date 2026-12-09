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

Attualmente l’ora di fine deve essere successiva all’ora di inizio nella stessa giornata. Un turno che termina dopo la mezzanotte non è ancora supportato. La stessa voce oraria, con identica tipologia e orari, non viene aggiunta due volte nella bozza.

Un turno **Intera giornata** non può convivere nello stesso giorno con turni **Da ora a ora**. L’app segnala il conflitto e non salva la bozza. Sono invece ammessi più turni orari nello stesso giorno; non è ancora attivo un controllo generale che impedisca intervalli sovrapposti.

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

Sigla e descrizione sono obbligatorie. La sigla può avere al massimo 12 caratteri e non può duplicare, ignorando maiuscole e minuscole, una sigla già presente. La descrizione può avere al massimo 80 caratteri.

### Modificare o eliminare una tipologia

Nell’elenco delle tipologie premi **Modifica** per caricare sigla, descrizione e colore nel modulo. Dopo aver apportato le modifiche, premi **Salva modifiche**.

Puoi eliminare una tipologia solo se non è usata da alcun turno salvato. L’app chiede conferma prima di eliminarla. Per tornare al calendario premi **Torna al calendario**.

La schermata **Modifica turni** consente di cambiare la tipologia associata a una voce già salvata. Se in una giornata ci sono più turni, seleziona prima la voce da modificare e poi scegli la nuova tipologia. Per ora questa schermata non permette di cambiare gli orari o eliminare una singola voce.

## 5. Salvataggio dei dati

Turni conserva i dati nel browser del dispositivo: usa IndexedDB quando disponibile e mantiene anche una copia LocalStorage per compatibilità e recupero. Se IndexedDB non è utilizzabile, l’app può ricorrere a LocalStorage e mostrare un avviso.

I dati non sono sincronizzati automaticamente con altri dispositivi o browser. Per ritrovare il calendario, usa lo stesso dispositivo, lo stesso browser e lo stesso profilo. La cancellazione dei dati del sito o del browser può rimuovere le copie salvate. Attualmente l’app non offre una funzione per esportare o trasferire il calendario: prima di cancellare i dati del browser o cambiare dispositivo, considera che potresti non poterli recuperare.

Se compare un messaggio che segnala un problema di caricamento, salvataggio o dati discordanti, non cancellare i dati del browser per tentare di risolverlo: l’app può bloccare le operazioni per evitare di sovrascrivere informazioni esistenti.

## 6. Domande frequenti

### Posso inserire più turni nello stesso giorno?

Sì, puoi inserire più turni con orari. Non puoi combinare turni orari e turni per l’intera giornata nella stessa data.

### Posso correggere un turno già salvato?

Puoi cambiarne la tipologia dalla schermata **Modifica turni**. Non puoi ancora modificarne gli orari né eliminare una singola voce.

### Posso inserire un turno che finisce il giorno dopo?

Non al momento. L’inserimento attuale richiede che l’orario di fine sia successivo a quello di inizio nella stessa giornata.

### Posso usare Turni su un altro dispositivo?

Il calendario viene conservato nel browser del dispositivo corrente e non si sincronizza automaticamente. Un altro dispositivo o browser avrà una propria copia.

### Perché non riesco a eliminare una tipologia?

Una tipologia usata da almeno un turno salvato non può essere eliminata. Modifica prima i turni che la usano; quando non è più associata al calendario, puoi eliminarla.

### Perché vedo un avviso dopo un salvataggio?

L’app può aver salvato i dati in un archivio alternativo o aver rilevato un problema con una copia di recupero. Leggi il messaggio mostrato. Se segnala dati discordanti o operazioni bloccate, evita di cancellare i dati del browser.

## 7. Funzionalità in sviluppo

Le funzionalità seguenti fanno parte del piano di sviluppo, ma non sono ancora disponibili:

- modificare gli orari di un turno già salvato;
- eliminare una singola voce di turno;
- inserire turni che attraversano la mezzanotte;
- impedire automaticamente le sovrapposizioni tra intervalli orari.

## Cronologia aggiornamenti

- **9 dicembre 2026** — Prima stesura: calendario, inserimento, tipologie, salvataggio e limiti attuali documentati sulla base del comportamento verificato nell’applicazione.
