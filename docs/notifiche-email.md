# Notifiche email

Il Worker invia un avviso all'indirizzo configurato come `ADMIN_EMAIL` quando arriva una proposta o una partecipazione. L'invio è facoltativo e usa Resend; se la chiave non è configurata o il provider rifiuta l'invio, la registrazione sul sito continua normalmente.

## Attivazione senza costi

1. Crea un account Resend usando lo stesso indirizzo configurato come `ADMIN_EMAIL` nel Worker. Con il mittente di prova `onboarding@resend.dev`, Resend limita le email alla casella dell'account finché non viene verificato un dominio.
2. Nel piano gratuito crea una chiave API con permesso di invio email. Non aggiungere un metodo di pagamento e non attivare i pagamenti a consumo.
3. Dalla cartella del progetto, esegui `npm.cmd exec -- wrangler secret put RESEND_API_KEY` e incolla la chiave nel prompt di Wrangler. Non salvarla nei file del progetto o nel repository.
4. Ridistribuisci con `npm.cmd exec -- wrangler deploy`.

Il piano gratuito di Resend indica 3.000 email al mese e un limite di 100 al giorno. Superati i limiti, senza un piano a pagamento o pagamenti a consumo, l'invio viene fermato; le partecipazioni continuano a essere registrate.
