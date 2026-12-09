# Backup prodotti eliminati

`2026-12-09_prodotti_esauriti_eliminati.json` — 1.280 prodotti eliminati dalla tabella `products`
il 9 dic 2026 perché risultavano esauriti (`out_of_stock = true`): 165 di lafavolasenzaglutine.it
e 1.115 di altri negozi. Ogni oggetto è la riga completa di `products` al momento dell'eliminazione,
più `_deleted_reason` e `_deleted_on`.

Per ripristinare un prodotto: reinserire la riga in `products` togliendo i campi `_deleted_*`
(e mettendo `out_of_stock = false` se è tornato disponibile).
