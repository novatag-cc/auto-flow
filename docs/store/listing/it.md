# Auto Flow: listing in Italiano (`it`)

Dashboard language: Italian. Translation of the English listing in [../listing.md](../listing.md),
with the terms of `src/i18n/it.json`.

**Name** (from the package, `_locales/it/messages.json`; 64 of 75 characters):

> Auto Flow – Clic automatico e compilazione automatica dei moduli

**Short description / summary** (from the package, `_locales/it/messages.json`; 130 of 132 characters):

> Clic automatico e compilazione moduli: registra clic e digitazione una volta, riproduci con un clic o al caricamento. 100% locale.

**Detailed description:**

> Auto Flow offre clic automatico, compilazione automatica dei moduli e registrazione di macro in Chrome.
> Avvia la registrazione, fai clic e scrivi come al solito, e Auto Flow salva ogni passaggio in un flusso.
> Premi Esegui per riprodurlo con un clic, oppure attiva l'Esecuzione automatica per un sito così il
> flusso parte da solo quando la pagina si carica, anche quando cambia pagina in un'app a pagina singola.
> Usalo per automatizzare attività ripetitive, come compilare lo stesso modulo ogni giorno, ripetere i
> passaggi di un test di QA o fare clic su una schermata di routine. Registra e riproduci: automazione del
> browser senza scrivere codice. I valori che digiti sono cifrati sul tuo dispositivo e non viene inviato
> nulla da nessuna parte.
>
> Auto Flow fa clic sugli elementi della pagina, non su punti dello schermo: ogni passaggio trova il suo
> elemento con un selettore CSS, quindi un flusso continua a funzionare se ridimensioni la finestra o
> scorri la pagina.
>
> Salva i passaggi ripetitivi che fai sulle pagine che visiti spesso e li ripete per te: chiudere un
> avviso sui cookie, aprire lo stesso menu, compilare gli stessi campi con gli stessi valori.
>
> FLUSSI
> Un flusso è un elenco di passaggi salvato per una pagina. Ogni passaggio fa clic su un elemento o
> compila un campo con un valore, e trova il suo elemento con un selettore CSS. Una pagina può avere più
> flussi, eseguiti dall'alto verso il basso; trascinali per riordinarli. Un indirizzo con * copre più
> pagine, ad esempio un intero sito.
>
> REGISTRA, OBIETTIVO, MODIFICA
> • Registra: esegui tu i passaggi; ogni clic diventa un passaggio di clic e ogni campo modificato un
>   passaggio di compilazione.
> • Obiettivo: scegli l'elemento di un passaggio facendo clic su di esso nella pagina.
> • Modifica a mano il selettore, il valore e il ritardo di qualsiasi passaggio. Brevi messaggi
>   confermano un salvataggio o spiegano un errore.
>
> ESEGUI O ESECUZIONE AUTOMATICA
> • Esegui avvia subito un flusso, con una barra nella pagina che mostra ogni passaggio, Pausa e
>   Interrompi. Se un elemento non compare mai, l'esecuzione si ferma su quel passaggio e propone di
>   aprire il flusso per correggerlo.
> • I passaggi di clic sono veri clic del mouse, inviati tramite il debugger di Chrome nella scheda in cui il flusso
>   è in esecuzione; nel frattempo Chrome mostra un avviso. Se lo annulli, il flusso continua con clic simulati.
> • L'Esecuzione automatica è disattivata all'inizio. Attivala per un flusso e da quel
>   momento parte da solo quando la pagina si
>   carica, e quando un'app a pagina singola passa a quell'indirizzo senza ricaricare. Parte un numero
>   limitato di volte di fila, quindi non va mai in loop.
> • "Metti in pausa tutte le esecuzioni automatiche" le ferma tutte in una volta.
>
> I TUOI DATI RESTANO CON TE
> • I flussi sono salvati nel tuo profilo di Chrome (e sincronizzati da Chrome sugli altri tuoi
>   dispositivi se la sincronizzazione di Chrome è attiva). Non viene inviato nulla allo sviluppatore né a
>   nessun altro; non ci sono statistiche di utilizzo.
> • I valori da compilare sono cifrati con una chiave che Auto Flow crea per te all'installazione, oppure
>   con una tua frase segreta (almeno 8 caratteri) impostata nelle Impostazioni, dove puoi mostrarla e
>   copiarla. La chiave resta in questo profilo di Chrome; un altro profilo o dispositivo la chiede una
>   volta.
> • I flussi cifrati con una chiave che questo profilo non ha mostrano un lucchetto, Tutti i record
>   indica quanti flussi di una pagina sono bloccati, e l'icona nella barra degli strumenti mostra "!"
>   finché non inserisci la chiave.
> • Auto Flow ha accesso a tutti i siti, perché puoi salvare un flusso per qualsiasi pagina. Agisce solo
>   dove esegui, registri o scegli un elemento, e sulle pagine dei flussi con l'Esecuzione automatica
>   attiva. Chrome permette di limitare questo accesso nei dettagli dell'estensione.
> • Esporta salva tutti i tuoi flussi in un unico file cifrato con una frase segreta; Importa aggiunge
>   i flussi da un file di questo tipo senza modificare quelli che hai.
>
> DODICI LINGUE
> English, 简体中文, हिन्दी, Español, Français, العربية, Português (Brasil), Русский, Deutsch, Italiano,
> 日本語 e 한국어.
> Auto Flow parte nella lingua del tuo browser quando è una di queste; cambiala in Impostazioni → Lingua.
>
> APP LOCALE FACOLTATIVA
> Una piccola app locale (vedi il README del progetto) permette ai profili di Chrome di un computer di
> condividere gli stessi flussi. Mentre Auto Flow è aperto in un altro profilo, viene a sapere subito di
> una modifica e chiede la chiave quando i flussi condivisi ne hanno bisogno.
>
> Codice sorgente disponibile (MIT + Commons Clause): https://github.com/novatag-cc/auto-flow
