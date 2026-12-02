# FIT&VIBE

אפליקציית מעקב תזונה ואימונים ללקוחות של FIT&VIBE. נפתחת מקישור, ונשמרת כאייקון במסך הבית (PWA).

- **שרת ונתונים:** Supabase (חינמי). משתמשים, סיסמאות, נתונים ותמונות. כל לקוח רואה רק את הנתונים שלו.
- **אחסון האתר:** GitHub Pages (חינמי).
- **המאמן:** החשבון הראשון שנרשם הופך אוטומטית למאמן, ורואה לשונית "ניהול".

## הקמה
1. ב־Supabase: SQL Editor → New query → להדביק את `supabase/setup.sql` → Run, ואחריו את `supabase/approval.sql` (אישור מנהל להרשמה).
2. Authentication → Sign In / Providers → Email: לכבות **Confirm email** (אחרת השרת החינמי שולח רק כמה מיילים בשעה).
3. Authentication → URL Configuration: Site URL = כתובת האתר ב־GitHub Pages.
4. ב־`config.js` לשים את Project URL ואת המפתח anon/publishable. לעולם לא את ה־secret.
5. להירשם ראשון באפליקציה (כדי להיות המאמן), ואז לשלוח את הקישור ללקוחות.

## AI בעתיד
`config.js` כולל `aiEndpoint: null`. כשיהיה, אפשר להוסיף צ׳אט וזיהוי תמונות דרך פונקציית שרת (Supabase Edge Function), בלי לבנות מחדש.

## תזכורות חכמות (Web Push)
- `supabase/push.sql`: טבלאות מנויים ויומן שליחה, ו־cron שמריץ את הפונקציה כל 15 דקות.
- `supabase/functions/push-reminders/index.ts`: הפונקציה (נבנית מ־`rules.js` + `main.part.js`). מפתחות VAPID נוצרים לבד בהרצה הראשונה ונשמרים ב־`private_config`.
- בדשבורד: Edge Functions → Via Editor → `push-reminders` → להדביק את `index.ts` → Deploy, ולכבות Verify JWT.
- אייפון: עובד רק כשהאפליקציה שמורה במסך הבית (iOS 16.4+).
