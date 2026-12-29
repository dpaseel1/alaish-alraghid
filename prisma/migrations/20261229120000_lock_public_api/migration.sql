-- إغلاق واجهة Supabase العامة (PostgREST) عن كل جداول الموقع.
-- الموقع يتصل عبر Prisma بحساب postgres (مالك الجداول)، فلا يتأثر بـ RLS ولا بسحب صلاحيات anon/authenticated.
-- لا يغيّر أي بيانات.

-- 1) تفعيل Row-Level Security على كل الجداول (بدون سياسات = لا وصول لأحد عبر الواجهة العامة)
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;

-- 2) سحب صلاحيات الأدوار العامة من الجداول الحالية، ومن أي جدول تنشئه migrations لاحقًا
-- (الشرط يُبقي الملف صالحًا على قواعد PostgreSQL خارج Supabase حيث لا توجد هذه الأدوار)
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
    END IF;
  END LOOP;
END $$;
