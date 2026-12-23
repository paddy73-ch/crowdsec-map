# Meine Geräte

Sag der Karte, welche Adressen dir gehören (Internet zu Hause, Handy, Büro). Dann gilt:

- Jede Tabelle zeigt hinter so einer Adresse eine kleine grüne Marke mit deinem Namen (Live-Angriffe, Decisions, IP-Fenster).
- Vor einem manuellen Ban eines eigenen Geräts, oder eines Netzes das eines enthält, erscheint eine Warnung ("Du sperrst dich eventuell selbst aus"), und der Knopf heisst **Trotzdem bannen**.
- Das KI-Werkzeug `ban_ip` lehnt sie ganz ab.

## Einrichten

Einstellungen > Einstellungen > **Meine Geräte**. Ein Eintrag pro Zeile oder mit Komma getrennt: eine IP oder ein Netz, dann ein optionaler Name.

```
203.0.113.7 Zuhause
198.51.100.0/24 Handy Swisscom
2001:db8:1::/48 Büro
```

Oder als Env-Variable `OWN_DEVICES=203.0.113.7 Zuhause, 198.51.100.0/24 Handy Swisscom`. Ein in der App gespeicherter Wert gilt vor der Env-Datei, bis du "Env-Datei-Wert verwenden" drückst. Eine KI kann diese Liste nicht ändern (set_config bietet sie nicht an).

## Was es nicht tut

Die Karte kann CrowdSec nicht daran hindern, eine Adresse selbst zu sperren (zum Beispiel nach einem Fehl-Login von dir). Dafür gehört die Adresse auf eine Allowlist (Ansicht Whitelists); dort geht auch ein befristeter Eintrag für eine wechselnde Handy-Adresse.
