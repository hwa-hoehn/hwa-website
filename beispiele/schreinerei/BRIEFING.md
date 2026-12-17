# Kundenbriefing (fiktiv) – Schreinerei Kühlbrandt

> Beispielprojekt von HWA – Höhn Web & Automatisierung. Betrieb, Personen,
> Adresse und Telefonnummer sind frei erfunden. Die Telefonnummer stammt aus
> dem Nummernbereich, den die Mobilfunkbetreiber für Medienproduktionen
> freihalten (0171 39200-00 bis -99).

## Der Betrieb

- **Schreinerei Kühlbrandt**, Lindenreuth im Fichtelgebirge, gegründet 1962
- Inhaberin: Schreinermeisterin **Johanna Kühlbrandt** (3. Generation)
- 14 Mitarbeitende, davon 3 in Ausbildung, eigene Werkstatt mit Ausstellungsraum
- Schwerpunkte: Küchen und Einbaumöbel, Innenausbau und Treppen,
  Tische und Einzelstücke, Aufarbeitung alter Möbel
- Kundschaft: Bauherren, Architekturbüros, Ferienhaus-Besitzer, Privatkunden
  mit Anspruch an Material und Verarbeitung

## Was die Kundin sich wünscht (O-Ton aus dem Erstgespräch)

1. „Bloß keine Holzmaserung im Hintergrund und kein Hobel-Clipart.
   Die Seite soll aussehen wie unsere Möbel: ruhig, präzise, ehrlich.“
2. „Wer bei uns 30.000 € für eine Küche ausgibt, muss Qualität sofort spüren –
   aber wir sind ein Handwerksbetrieb, kein Möbelhaus. Nicht abgehoben.“
3. „Unsere Arbeiten sollen mit Material und Bauzeit gezeigt werden,
   nicht nur als schöne Bilder.“
4. „Das Holz kommt bei uns überwiegend aus der Region. Das soll man merken.“
5. „Ich will weniger unklare Anfragen. Die Leute sollen gleich sagen,
   worum es geht und wann.“
6. „Wir suchen ständig Leute. Karriere und Ausbildung müssen sichtbar sein.“
7. „Keine Cookie-Banner, kein Tracking. Und auf dem Handy muss alles gehen.“

## Umsetzung (Neubau November 2026)

Eine Idee: Aus einem Eichenstamm werden die Fronten der Küche am Hang. Der Satz „Die Fronten stammen aus einem einzigen Eichenstamm“ wird gezeigt, nicht nur behauptet.

| Wunsch | Lösung auf der Seite |
|---|---|
| Ruhig, präzise, ehrlich | Papierton, fast schwarze Schrift, das Holz ist die einzige Farbe; eine Bewegung, der Rest der Seite bleibt still |
| Qualität ohne Abgehobenheit | Piazzolla, eine kantige Serifenschrift mit Handwerkscharakter, keine Großbuchstaben-Labels |
| Arbeiten mit Fakten | Holzliste bei jeder Arbeit immer sichtbar, ohne Klick |
| Holz aus der Region | Ein Maßstab von 0 bis 60 km mit den fünf Hölzern an ihrer Entfernung |
| Qualifizierte Anfragen | Formular mit Projektart, Zeitraum und optionalem Budgetrahmen, Telefon gleichrangig |
| Fachkräfte | „Bei uns arbeiten“ mit drei Stellen, Bewerbung im Formular vorausgewählt |
| Datenschutz, Mobil | Schrift lokal, keine externen Dienste, kein Tracking; eigene Kamerafahrt fürs Hochformat, feste Leiste am Handy |

## Technik

- Statisch, ohne Framework und ohne Bibliotheken. Bildfolge auf einem Canvas, gesteuert über die Scrollposition, natives Scrollen
- Bei reduzierter Bewegung und Datensparmodus keine Folge, die Seite steht vollständig untereinander; ohne JavaScript ebenso
- Die Render-Skripte liegen nicht im Repo

## Lizenzen

- Schrift: Piazzolla, SIL Open Font License 1.1 (Lizenztext im Ordner `fonts/`), lokal eingebunden
- Bilder: siehe `img/BILDNACHWEIS.md`
