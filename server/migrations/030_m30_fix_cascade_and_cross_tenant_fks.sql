-- 030_m30_fix_cascade_and_cross_tenant_fks.sql
-- Fix foreign key constraints that prevent tenant deletion or cascade improperly.
-- Also re-points any cross-tenant department/category assignments back to the correct tenant.

DO $$
BEGIN
  -- 1. marslab_schema.users (department_id) -> SET NULL on delete
  ALTER TABLE marslab_schema.users DROP CONSTRAINT IF EXISTS users_department_id_fkey;
  ALTER TABLE marslab_schema.users 
    ADD CONSTRAINT users_department_id_fkey 
    FOREIGN KEY (department_id) REFERENCES marslab_schema.departments(id) ON DELETE SET NULL;

  -- 2. marslab_schema.users (category_id) -> SET NULL on delete
  ALTER TABLE marslab_schema.users DROP CONSTRAINT IF EXISTS users_category_id_fkey;
  ALTER TABLE marslab_schema.users 
    ADD CONSTRAINT users_category_id_fkey 
    FOREIGN KEY (category_id) REFERENCES marslab_schema.categories(id) ON DELETE SET NULL;

  -- 3. marslab_schema.departments (created_by) -> SET NULL on delete
  ALTER TABLE marslab_schema.departments DROP CONSTRAINT IF EXISTS departments_created_by_fkey;
  ALTER TABLE marslab_schema.departments 
    ADD CONSTRAINT departments_created_by_fkey 
    FOREIGN KEY (created_by) REFERENCES marslab_schema.users(id) ON DELETE SET NULL;

  -- 4. marslab_schema.categories (department_id) -> CASCADE on delete
  ALTER TABLE marslab_schema.categories DROP CONSTRAINT IF EXISTS categories_department_id_fkey;
  ALTER TABLE marslab_schema.categories 
    ADD CONSTRAINT categories_department_id_fkey 
    FOREIGN KEY (department_id) REFERENCES marslab_schema.departments(id) ON DELETE CASCADE;

  -- 5. marslab_schema.categories (created_by) -> SET NULL on delete
  ALTER TABLE marslab_schema.categories DROP CONSTRAINT IF EXISTS categories_created_by_fkey;
  ALTER TABLE marslab_schema.categories 
    ADD CONSTRAINT categories_created_by_fkey 
    FOREIGN KEY (created_by) REFERENCES marslab_schema.users(id) ON DELETE SET NULL;

  -- 6. marslab_schema.renewals (department_id, category_id, created_by) -> SET NULL on delete
  ALTER TABLE marslab_schema.renewals DROP CONSTRAINT IF EXISTS renewals_department_id_fkey;
  ALTER TABLE marslab_schema.renewals 
    ADD CONSTRAINT renewals_department_id_fkey 
    FOREIGN KEY (department_id) REFERENCES marslab_schema.departments(id) ON DELETE SET NULL;

  ALTER TABLE marslab_schema.renewals DROP CONSTRAINT IF EXISTS renewals_category_id_fkey;
  ALTER TABLE marslab_schema.renewals 
    ADD CONSTRAINT renewals_category_id_fkey 
    FOREIGN KEY (category_id) REFERENCES marslab_schema.categories(id) ON DELETE SET NULL;

  ALTER TABLE marslab_schema.renewals DROP CONSTRAINT IF EXISTS renewals_created_by_fkey;
  ALTER TABLE marslab_schema.renewals 
    ADD CONSTRAINT renewals_created_by_fkey 
    FOREIGN KEY (created_by) REFERENCES marslab_schema.users(id) ON DELETE SET NULL;

  -- 7. marslab_schema.quotations (department_id, created_by) -> SET NULL on delete
  ALTER TABLE marslab_schema.quotations DROP CONSTRAINT IF EXISTS quotations_department_id_fkey;
  ALTER TABLE marslab_schema.quotations 
    ADD CONSTRAINT quotations_department_id_fkey 
    FOREIGN KEY (department_id) REFERENCES marslab_schema.departments(id) ON DELETE SET NULL;

  ALTER TABLE marslab_schema.quotations DROP CONSTRAINT IF EXISTS quotations_created_by_fkey;
  ALTER TABLE marslab_schema.quotations 
    ADD CONSTRAINT quotations_created_by_fkey 
    FOREIGN KEY (created_by) REFERENCES marslab_schema.users(id) ON DELETE SET NULL;

  -- 8. marslab_schema.activity_logs (user_id) -> CASCADE on delete
  ALTER TABLE marslab_schema.activity_logs DROP CONSTRAINT IF EXISTS activity_logs_user_id_fkey;
  ALTER TABLE marslab_schema.activity_logs 
    ADD CONSTRAINT activity_logs_user_id_fkey 
    FOREIGN KEY (user_id) REFERENCES marslab_schema.users(id) ON DELETE CASCADE;

  -- 9. marslab_schema.notifications (user_id) -> CASCADE on delete
  ALTER TABLE marslab_schema.notifications DROP CONSTRAINT IF EXISTS notifications_user_id_fkey;
  ALTER TABLE marslab_schema.notifications 
    ADD CONSTRAINT notifications_user_id_fkey 
    FOREIGN KEY (user_id) REFERENCES marslab_schema.users(id) ON DELETE CASCADE;

  -- 10. marslab_schema.renewal_history (performed_by) -> SET NULL on delete
  ALTER TABLE marslab_schema.renewal_history DROP CONSTRAINT IF EXISTS renewal_history_performed_by_fkey;
  ALTER TABLE marslab_schema.renewal_history 
    ADD CONSTRAINT renewal_history_performed_by_fkey 
    FOREIGN KEY (performed_by) REFERENCES marslab_schema.users(id) ON DELETE SET NULL;

  -- 11. marslab_schema.tenant_deletion_requests (requested_by) -> SET NULL on delete
  ALTER TABLE marslab_schema.tenant_deletion_requests DROP CONSTRAINT IF EXISTS tenant_deletion_requests_requested_by_fkey;
  ALTER TABLE marslab_schema.tenant_deletion_requests 
    ADD CONSTRAINT tenant_deletion_requests_requested_by_fkey 
    FOREIGN KEY (requested_by) REFERENCES marslab_schema.users(id) ON DELETE SET NULL;

  -- 12. Fix cross-tenant assignments:
  -- Any user whose department belongs to another tenant: reassign to matching tenant's dept or NULL
  UPDATE marslab_schema.users u
  SET department_id = (
    SELECT d.id FROM marslab_schema.departments d 
    WHERE d.tenant_id = u.tenant_id AND d.slug = 'software-renewals' 
    LIMIT 1
  )
  WHERE u.department_id IS NOT NULL 
    AND EXISTS (
      SELECT 1 FROM marslab_schema.departments d 
      WHERE d.id = u.department_id AND d.tenant_id != u.tenant_id
    );

  -- Any user whose category belongs to another tenant: reassign or set NULL
  UPDATE marslab_schema.users u
  SET category_id = (
    SELECT c.id FROM marslab_schema.categories c 
    WHERE c.tenant_id = u.tenant_id 
    LIMIT 1
  )
  WHERE u.category_id IS NOT NULL 
    AND EXISTS (
      SELECT 1 FROM marslab_schema.categories c 
      WHERE c.id = u.category_id AND c.tenant_id != u.tenant_id
    );

END $$;
