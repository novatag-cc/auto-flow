# Auto Flow: listing in Deutsch (`de`)

Dashboard language: German. Translation of the English listing in [../listing.md](../listing.md),
with the terms of `src/i18n/de.json`.

**Name** (from the package, `_locales/de/messages.json`; 58 of 75 characters):

> Auto Flow – Auto Clicker & Formulare automatisch ausfüllen

**Short description / summary** (from the package, `_locales/de/messages.json`; 132 of 132 characters):

> Auto Clicker und Formular-Ausfüller: Klicks und Eingaben einmal aufzeichnen und wiedergeben, per Klick oder beim Laden. 100 % lokal.

**Detailed description:**

> Auto Flow ist ein Auto Clicker und Makro-Rekorder für Chrome, mit dem Sie
> Formulare automatisch ausfüllen. Starten Sie die Aufzeichnung, klicken und tippen Sie wie gewohnt, und Auto Flow speichert
> jeden Schritt als Flow. Mit Abspielen wird er mit einem Klick wiederholt, oder Sie schalten für eine
> Website die Auto-Ausführung ein, damit der Flow von selbst läuft, wenn die Seite lädt, auch bei
> Seitenwechseln in Single-Page-Apps. So automatisieren Sie wiederkehrende Aufgaben, etwa jeden Tag
> dasselbe Formular ausfüllen, QA-Testschritte wiederholen oder sich durch eine Routinemaske klicken.
> Browser-Automatisierung: einfach aufzeichnen und wiedergeben, ganz ohne Code. Die eingegebenen Werte werden
> auf Ihrem Gerät verschlüsselt, und nichts wird irgendwohin gesendet.
>
> Auto Flow klickt die Elemente der Seite selbst an, nicht Punkte auf dem Bildschirm: Jeder Schritt findet
> sein Element über einen CSS-Selektor, daher funktioniert ein Flow weiter, wenn das Fenster seine Größe
> ändert oder die Seite scrollt.
>
> Es speichert die wiederkehrenden Schritte, die Sie auf häufig besuchten Seiten ausführen, und wiederholt
> sie für Sie: ein Cookie-Banner schließen, dasselbe Menü öffnen, dieselben Felder mit denselben Werten
> ausfüllen.
>
> FLOWS
> Ein Flow ist eine Liste von Schritten, die für eine Seite gespeichert ist. Jeder Schritt klickt ein
> Element an oder füllt ein Feld mit einem Wert aus und findet sein Element über einen CSS-Selektor. Eine
> Seite kann mehrere Flows haben, die von oben nach unten laufen; ziehen Sie sie, um die Reihenfolge zu
> ändern. Eine Adresse mit * deckt mehrere Seiten ab, z. B. eine ganze Website.
>
> AUFZEICHNEN, ZIEL, BEARBEITEN
> • Aufzeichnen: Führen Sie die Schritte selbst aus; jeder Klick wird ein Klick-Schritt und jedes
>   bearbeitete Feld ein Ausfüll-Schritt.
> • Ziel: Wählen Sie das Element eines Schritts aus, indem Sie es auf der Seite anklicken.
> • Bearbeiten Sie Selektor, Wert und Verzögerung jedes Schritts von Hand. Kurze Meldungen bestätigen das
>   Speichern oder erklären einen Fehler.
>
> ABSPIELEN ODER AUTO-AUSFÜHRUNG
> • Abspielen führt einen Flow sofort aus, mit einer Leiste auf der Seite, die jeden Schritt, Pausieren
>   und Stoppen zeigt. Erscheint ein Element nie, pausiert der Ablauf bei diesem Schritt und bietet an,
>   den Flow zum Korrigieren zu öffnen.
> • Klickschritte sind echte Mausklicks, gesendet über den Debugger von Chrome in dem Tab, in dem der Flow läuft;
>   Chrome zeigt dabei einen Hinweis. Wenn Sie ihn abbrechen, läuft der Flow mit simulierten Klicks weiter.
> • Die Auto-Ausführung ist standardmäßig aus. Schalten Sie sie für einen Flow ein; von da an
>   läuft er von selbst, wenn die Seite
>   lädt, und wenn eine Single-Page-App ohne Neuladen zu dieser Adresse wechselt. Er läuft nur eine
>   begrenzte Anzahl von Malen hintereinander und gerät so nie in eine Schleife.
> • "Alle Auto-Ausführungen pausieren" stoppt alle Auto-Ausführungen auf einmal.
>
> IHRE DATEN BLEIBEN BEI IHNEN
> • Flows werden in Ihrem Chrome-Profil gespeichert (und von Chrome mit Ihren anderen Geräten
>   synchronisiert, wenn die Chrome-Synchronisierung an ist). Nichts wird an den Entwickler oder an
>   andere gesendet; es gibt keine Analysen.
> • Ausfüllwerte werden mit einem Schlüssel verschlüsselt, den Auto Flow bei der Installation für Sie
>   erzeugt, oder mit einer eigenen Passphrase (mindestens 8 Zeichen), die Sie in den Einstellungen
>   festlegen, wo Sie sie anzeigen und kopieren können. Der Schlüssel bleibt in diesem Chrome-Profil; ein
>   anderes Profil oder Gerät fragt einmal danach.
> • Flows, die mit einem Schlüssel verschlüsselt sind, den dieses Profil nicht hat, zeigen ein Schloss,
>   Alle Einträge zeigt, wie viele Flows einer Seite gesperrt sind, und das Symbol in der Symbolleiste
>   zeigt "!", bis Sie den Schlüssel eingeben.
> • Auto Flow hat Zugriff auf alle Websites, weil Sie einen Flow für jede Seite speichern können. Es wird
>   nur dort aktiv, wo Sie abspielen, aufzeichnen oder ein Element auswählen, sowie auf den Seiten von
>   Flows mit eingeschalteter Auto-Ausführung. In Chrome lässt sich dieser Zugriff in den Details der
>   Erweiterung einschränken.
> • Exportieren speichert alle Ihre Flows in einer mit einer Passphrase verschlüsselten Datei; Importieren
>   fügt Flows aus einer solchen Datei hinzu, ohne Ihre vorhandenen zu ändern.
>
> ZWÖLF SPRACHEN
> English, 简体中文, हिन्दी, Español, Français, العربية, Português (Brasil), Русский, Deutsch, Italiano,
> 日本語 und 한국어.
> Auto Flow startet in der Sprache Ihres Browsers, wenn sie eine davon ist; ändern Sie sie unter
> Einstellungen → Sprache.
>
> OPTIONALE LOKALE APP
> Eine kleine lokale App (siehe README des Projekts) lässt die Chrome-Profile auf einem Computer dieselben
> Flows teilen. Ist Auto Flow in einem anderen Profil geöffnet, erfährt es sofort von einer Änderung und
> fragt nach dem Schlüssel, wenn die geteilten Flows einen brauchen.
>
> Quellcode verfügbar (MIT + Commons Clause): https://github.com/novatag-cc/auto-flow
