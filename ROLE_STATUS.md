# Status van de rollen in de Python-versie

Dit document gebruikt `roles.js` als regelspecificatie. **Volledig** betekent dat de Python-server de beschreven kracht, geldige doelen, gevolgen en relevante winstvoorwaarde verwerkt. **Deels** betekent dat de basisactie werkt, maar de unieke kracht nog door de spelleider wordt uitgevoerd. **Spelleider** betekent dat de kaart en Nederlandse uitleg zichtbaar zijn, maar het effect nog niet automatisch wordt toegepast.

## Volledig geïmplementeerd

| Rol | Werkende kracht |
|---|---|
| Heks | Heeft één genezingsdrank en één gifdrank per spel, ziet na de roedelkeuze het slachtoffer en gebruikt maximaal één drankje per nacht. |
| Dorpeling | Heeft geen speciale actie en neemt normaal deel aan de dorpsstemming. |
| Ziener | Onderzoekt iedere nacht precies één speler en ziet of die goed of slecht lijkt. |
| Leerling-ziener | Krijgt de onderzoeksactie nadat de oorspronkelijke Ziener is gestorven. |
| Dwaas | Krijgt een persoonlijke overwinning wanneer die overdag wordt verbannen. |
| Vrijmetselaar | Ziet privé welke andere spelers Vrijmetselaar zijn. |
| Hiërofant | Ziet privé hoeveel levende spelers tot Team Weerwolf behoren. |
| Lycan | Speelt voor het Dorp, maar verschijnt voor de Ziener als slecht. |
| Begrafenisondernemer | Ziet privé of een overlijden door een nachtelijke aanval of dorpsstemming kwam. |
| Weerwolf | Stemt 's nachts met de roedel; het gezamenlijke doelwit wordt bij dageraad aangevallen. |
| Handlanger | Ziet privé wie de weerwolven zijn en wint mee met Team Weerwolf. |
| Leerlooier | Krijgt een persoonlijke overwinning wanneer die via de dorpsstemming wordt verbannen. |
| Cupido | Vanaf zes spelers: koppelt in de eerste nacht twee geliefden; zij zien elkaar en sterven samen. |
| Sheriff | Is publiek zichtbaar en de stem van de Sheriff telt overdag dubbel. |
| Dief | Wisselt in de eerste nacht de hoofdrolkaart met één gekozen speler; beide gsm's tonen daarna hun nieuwe rol. |
| Beschermengel | Kiest iedere nacht één levende speler, eventueel zichzelf; een wolvenaanval op die speler mislukt. De verteller ziet keuze en resultaat. |
| Dokter | Beschermt iedere nacht één levende speler tegen de wolvenaanval; zichzelf succesvol redden kan eenmaal per spel. |
| Dodenbezweerder | Kan eenmaal per spel één speler uit de meest recente sterfgebeurtenis terugbrengen en mag de kracht voor een latere nacht bewaren. |
| Dubbelganger | Kiest in de eerste nacht één andere speler en kopieert diens hoofdrol; de gekozen speler behoudt de eigen rolkaart. |

## Deels geïmplementeerd

| Rol | Wat werkt al | Wat nog ontbreekt |
|---|---|---|
| Alfaweerwolf | Ziet de roedel en stemt mee over de nachtelijke aanval. | Na eigen dood een extra slachtoffer kiezen en doden. |
| Grote boze wolf | Ziet de roedel en stemt mee over de nachtelijke aanval. | Een tweede aanval zolang de roedel intact is. |
| Mystieke wolf | Ziet de roedel en stemt mee over de nachtelijke aanval. | De exacte rol van één speler onderzoeken. |
| Omegawolf | Ziet de roedel en stemt mee over de nachtelijke aanval. | Dagelijkse bevestiging van het uitgesproken woord “weerwolf”. |
| Eenzame wolf | Ziet de roedel en stemt mee over de nachtelijke aanval. | Alleen winnen wanneer dit de laatst levende weerwolf is. |
| Welp | Ziet de roedel en stemt mee over de nachtelijke aanval. | Na verbanning de roedel in de volgende nacht twee slachtoffers geven. |
| Berouwvolle weerwolf | Wordt wakker met de roedel en stemt mee. | De afwijkende overwinning met het Dorp volledig verwerken. |

## Nog door de spelleider verwerkt

| Rol | Kracht die nog automatisch moet worden geïmplementeerd |
|---|---|
| Jager | Kiest bij zijn dood één andere speler die ook sterft. |
| Oude man | Sterft nadat genezing te vaak een overlijden heeft voorkomen. |
| Zieke | Kiest na een nachtelijke aanval één aanvaller die sterft. |
| Advocaat | Beschermt iemand tegen verbanning en mag niet tweemaal na elkaar hetzelfde doel kiezen. |
| Zondebok | Wordt zelf verbannen wanneer de dorpsstemming exact gelijk eindigt. |
| Ongelukkig slachtoffer | Sterft in plaats van een speler die direct naast hem of haar zit. |
| Beul | Start een nieuwe stemming wanneer iemand van Team Weerwolf wordt verbannen. |
| Martelaar | Kan zichzelf opofferen voor de speler die overdag verbannen zou worden. |
| Priester | Geeft een blijvend schild dat de volgende weerwolfaanval blokkeert. |
| Oude vrouw | Maakt iemand de volgende dag stil en herhaalt niet direct hetzelfde doel. |
| Tovenaar | Kan eenmaal iemand stil maken en eenmaal iemand verhinderen te stemmen. |
| Slapeloze | Kan eenmaal wandelen en ontdekt de dichtstbijzijnde weerwolf. |
| Waarzegger | Zoekt de Ziener en krijgt diens kracht zodra die gevonden is. |
| Edelman | Slaat de volgende dagfase over wanneer die sterft. |
| Aura-ziener | Ontdekt of een gekozen speler een speciale kracht heeft. |
| Magiër | Probeert een weerwolf te beheersen en stuurt daarna diens aanvallen. |
| Gifmenger | Vergiftigt om de twee nachten; onbehandeld gif doodt twee nachten later. |
| Gevallen engel | Voert iedere nacht een afzonderlijke, niet te blokkeren aanval uit. |
| Moordenaar | Kiest na eigen verbanning één andere speler die ook sterft. |
| Brandstichter | Merkt spelers en kan de gemarkeerde spelers later in brand steken. |
| Weeskind | Koppelt zich iedere nacht aan iemand en deelt diens dood of genezing. |
| Schurk | Kiest twee doelwitten en heeft een persoonlijke overlevings- en winstvoorwaarde. |
| Geest | De eerste dode speler kan na latere sterfgevallen een beperkte letterhint geven. |

## Testdekking

De regressietests controleren onder meer:

- dat iedere rolkaart in iedere fase veilig wordt opgebouwd;
- dat iedere rol een expliciete implementatiestatus heeft;
- dat alle combinaties voor dubbele rollen symmetrisch worden beoordeeld;
- dat roedelacties, doelvalidatie, winsttelling en eindonthulling geen geheime informatie lekken;
- dat Heks, Cupido, Sheriff, Dief, Beschermengel, Dokter, Dodenbezweerder en Dubbelganger hun volledige serverflow doorlopen;
- dat niet-volledig geïmplementeerde rollen niet gekozen of automatisch uitgedeeld kunnen worden.
