# Before It Goes to Print · לפני שיורד לדפוס

[![Check](https://github.com/benrotbach/print-inbox/actions/workflows/check.yml/badge.svg)](https://github.com/benrotbach/print-inbox/actions/workflows/check.yml)

**An AI automation demo for Hebrew print-shop orders.** Customers change open orders in free-text messages. A language model extracts the details with a quote for each one, fixed code checks every quote and spots contradictions, and a person decides before anything goes to print.

- **[Live demo](https://benrotbach.github.io/print-inbox/)** · **[Case study](https://benrotbach.github.io/print-inbox/case-study.html)** (both in Hebrew)
- **Stack:** JavaScript with no external libraries, Node.js, OpenAI Responses API with a strict JSON Schema, GitHub Actions, GitHub Pages.
- **My role:** problem definition, product spec, test scenarios, design decisions, and directing the development. The code was written by two AI agents, Hermes and Claude.
- **Status:** a working demo on fictional data, with recorded model answers. No WhatsApp or order-system connection yet.

![הזמנה פתוחה: בהזמנה רשום 250, הלקוח כתב 230, והמערכת מחכה להחלטה של אדם](screenshots/desktop.png)

<div dir="rtl">

## מה זה עושה
לקוחות משנים הזמנות פתוחות בהודעות חופשיות, והפרטים מתפזרים. המערכת מחברת את ההודעות להזמנה אחת, מראה מה סגור ומה חסר, ומכינה טיוטת תשובה לאישור של אדם.

המוצר מיועד רק ללקוחות עם הזמנה פתוחה. שאלות מחיר וזמינות מזוהות, עוברות למכירות ונעצרות שם.

## התפקיד שלי
זיהוי הבעיה, אפיון המוצר וגבולותיו, תרחישים והודעות לדוגמה, החלטות עיצוב וניהול הפיתוח.

הקוד נכתב בידי שני סוכני AI:
- הסוכן **Hermes** כתב את מנוע החילוץ והאימות, השרת המקומי וההנחיות למודל.
- הסוכן **Claude** כתב את הממשק, כללי הניתוב, הבדיקות ועמוד הפרויקט.

## איך זה עובד

</div>

```mermaid
flowchart TD
  A["הודעת לקוח"] --> B["ניתוח ב־LLM"]
  B --> C["נתונים מובנים, JSON"]
  C --> D["אימות מול המקור"]
  D --> E["זיהוי סתירות"]
  E --> F["מנוע חוקים"]
  F --> G["ניתוב למחלקות"]
  G --> H["אישור אנושי"]
  E -- "יש סתירה" --> H
  H -- "הלקוח עונה" --> A
  H --> I["בריף לייצור"]
  classDef words fill:#ffe500,stroke:#0e1417,color:#0e1417
  classDef model fill:#1fb8ee,stroke:#0e1417,color:#0e1417
  classDef code fill:#0e1417,stroke:#93a2ab,color:#ffffff
  classDef person fill:#c9006b,stroke:#0e1417,color:#ffffff
  class A words
  class B,C model
  class D,E,F,G,I code
  class H person
```

<div dir="rtl">

צהוב: המילים של הלקוח. ציאן: המודל. שחור: קוד קבוע. מג׳נטה: אדם.

1. **המודל מצטט.** לכל פרט הוא מביא מילים מתוך ההודעה (`instructions.txt`, `server.mjs`).
2. **הבדיקה משווה.** ציטוט שלא נמצא בהודעה, או שלא מתאים למספר, נדחה (`engine.js`).
3. **ההודעות מתחברות להזמנה אחת.** ערך חדש מחליף ערך קודם רק כשהלקוח כתב שזה תיקון. אחרת אדם בוחר (`mergeThread` ב־`engine.js`).
4. **כללים קבועים מחליטים** מי מטפל, מה חסר, מה כתוב בטיוטה ומה השלב הבא (`triage.js`). המודל לא מאשר ייצור ולא כותב ללקוח.

**דוגמה לכשל אמיתי:** באחת ההקלטות המודל ציטט ״ובעֶצם״ עם סימן ניקוד שלא היה בהודעה. הבדיקה דחתה את הציטוט, והכללים מעבירים מצב כזה להחלטה של אדם. [ההסבר המלא בעמוד הפרויקט](https://benrotbach.github.io/print-inbox/case-study.html#case).

## מה עובד, מה מדומה ומה מתוכנן
- **עובד:** חילוץ עם ציטוטים, אימות, זיהוי סתירות, כללים וניתוב, טיוטות לאישור, דף ללקוח, בדיקת PDF ראשונית ובריף עם גרסאות.
- **עובד רק בהרצה מקומית:** קריאה חיה למודל.
- **מדומה:** הלקוחות, ההזמנות, תשובות המחלקות והשליחה. תשובות המודל בדמו אמיתיות, והוקלטו מראש.
- **מתוכנן, עוד לא נבנה:** WhatsApp, חיבור למערכת הזמנות, Webhooks, משתמשים והרשאות, וניסיון עם בית דפוס אמיתי.

[פירוט מלא של התנהגות הדמו](docs/demo.md).

## בדיקות

### בדיקות תוכנה
48 בדיקות אוטומטיות, בלי מפתח ובלי מודל. הן רצות ב־GitHub Actions בכל העלאת קוד, יחד עם בדיקה של קבצים חסרים, תחביר ודליפת מפתחות.

### בדיקות המודל (13.12.2026, gpt-6-luna)
- 20 הודעות בודדות, 3 ריצות לכל אחת: סוג הפנייה היה נכון ב־60 מתוך 60, ו־76 מתוך 78 השדות שנבדקו.
- 12 שיחות, 3 ריצות לכל אחת: 35 מתוך 36 הגיעו לשלב הנכון.

### מה הבדיקות לא מוכיחות
- המדגם קטן, וההודעות נכתבו לצורך הבדיקה. הן לא הגיעו מלקוחות אמיתיים.
- אלה התוצאות אחרי תיקונים. בריצה הראשונה של השיחות 17 מתוך 24 עברו, ורוב הכשלים היו מספר הזמנה שהבדיקה דחתה. אחרי התיקון נוספו 4 שיחות חדשות, שגם אחת מהן הביאה לתיקון קטן.
- בדיקות המודל לא הורצו שוב מאז, גם אחרי ששונו כללים בקוד.

## הרצה מקומית
- הפעלה: `start.ps1` מבקש מפתח OpenAI, שומר אותו רק בזיכרון ומפעיל את השרת ב־127.0.0.1:4178.
- `node check.mjs` בודק קישורים, תחביר ודליפת מפתחות.
- `node --test test.mjs` מריץ את בדיקות התוכנה.
- `node record.mjs` מקליט מחדש את הודעות הדמו.
- `node holdout.mjs` ו־`node holdout-threads.mjs` בודקים הודעות ושיחות שלא מופיעות בהנחיות למודל.

הקלטה ובדיקות המודל דורשות שרת פעיל ומפתח, והקריאות בתשלום.

אחרי שינוי בקובץ קוד מריצים `node check.mjs --stamp`, כדי שדפדפנים לא יערבבו דף חדש עם קוד ישן.

## הקבצים
- המנוע, `engine.js`: אימות ציטוטים וחיבור הודעות.
- `triage.js`: כללים, ניתוב, טיוטות ובריף.
- `pdfcheck.js`: בדיקת PDF בדפדפן.
- `orders.js`, `messages.json`: הזמנות והודעות בדויות.
- `recordings.js`: תשובות המודל שהוקלטו.
- `server.mjs`, `instructions.txt`: השרת המקומי וההנחיות למודל.
- `index.html`, `case-study.html`: הדמו ועמוד הפרויקט.

## גופן
Rubik, ברישיון SIL Open Font License (`fonts/OFL-rubik.txt`). הוא נטען מהפרויקט עצמו, בלי פנייה ל־Google.

</div>
