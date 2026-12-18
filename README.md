# Utility-WebSite

[![Open in Bolt](https://bolt.new/static/open-in-bolt.svg)](https://bolt.new/~/sb1-8sqyfsoy)


## Interactive Map

La mappa è integrata nella pagina riservata del portale. Gli utenti autenticati possono cercare e filtrare i waypoint. Gli amministratori possono aggiungere, modificare ed eliminare punti e categorie. Le categorie con punti associati non sono eliminabili.

### Configurazione dell’archivio condiviso

1. Nel progetto Supabase già collegato al portale, eseguire la migrazione `supabase/migrations/20261218000000_interactive_map.sql` tramite SQL Editor o il normale processo di migrazione del progetto.
2. Distribuire `supabase/functions/interactive-map` nello stesso progetto Supabase. Con la CLI configurata usare `supabase functions deploy interactive-map --project-ref <project-ref>`.
3. Pubblicare il portale con il workflow GitHub Pages esistente. Le variabili Vite Supabase sono le stesse già usate dal portale.

La migrazione crea tabelle separate con RLS attiva e inserisce un primo elenco di 39 attività pubbliche. Le posizioni iniziali sono indicative a livello di città. Un amministratore può selezionare un punto, modificarlo e posizionarlo sulla mappa. Le fonti e gli appunti sono consultabili nei dettagli. Non viene eliminato alcun dato del portale esistente.

La funzione usa l’autenticazione già presente in `access-manager` e verifica il ruolo amministratore sul server per le modifiche. Il portale esistente conserva password in chiaro nella tabella `app_users`. Prima di un utilizzo sensibile è consigliata la migrazione a Supabase Auth con password gestite in modo sicuro.

Se la funzione condivisa non è ancora disponibile, l’interfaccia offre esplicitamente un archivio locale nel browser. Le modifiche locali rimangono su quel dispositivo e sono esportabili in JSON. Non vengono sincronizzate automaticamente con Supabase.
