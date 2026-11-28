# Simulatore di donazioni — prototipo locale

Prototipo frontend bilingue (italiano/inglese) per simulare preferenze di donazione. Non raccoglie né trasferisce denaro e non invia partecipazioni a un server.

## Avvio

Apri `index.html` in un browser aggiornato. Non servono dipendenze o un server locale.

## Come funziona la demo

- Le sei categorie, lo slider da €1 a €200 e i pulsanti rapidi sono valori provvisori.
- Il totale parte da €0 e cresce con le partecipazioni registrate in questa demo.
- Il countdown dura 30 giorni dalla prima apertura nel browser e la scadenza si conserva in locale. Alla scadenza il prototipo blocca nuove partecipazioni. Per un sito pubblicato, la scadenza dovrà essere unica per tutti e configurata lato server quando la campagna viene avviata.
- Alla chiusura della simulazione, il destinatario con la somma virtuale più alta risulta vincitore e riceve tutto il totale virtuale. Non corrisponde a denaro reale: il prototipo non raccoglie né trasferisce fondi.
- Le partecipazioni e le proposte libere sono salvate solo in `localStorage` nel browser corrente. La pagina mostra tutte le partecipazioni, 10 per pagina, con destinatario e data, ma nasconde gli importi individuali, il totale complessivo e gli aggregati per categoria fino alla chiusura. Alla scadenza mostra i totali per categoria e il vincitore; i destinatari liberi restano fuori dai risultati finché non vengono approvati, funzione prevista per il backend. Per cancellare i dati, usa le impostazioni del browser.
- Una proposta libera resta in attesa e non viene conteggiata nel totale: è una scelta provvisoria della demo, da confermare prima di progettare il backend.
- Nessun dato viene inviato a un server. I normali metadati tecnici dipendono dal dispositivo e dalla connessione.

## File

- `index.html` — interfaccia e contenuti
- `styles.css` — layout responsive e stili
- `app.js` — lingua, interazioni e dati dimostrativi locali

## Decisioni ancora aperte

Nome e identità definitivi, categorie e importi, durata e regole della campagna, trattamento delle proposte in attesa, pubblicazione dei risultati e testo privacy. Backend, database, pannello amministrativo e protezioni anti-bot sono fasi successive.








