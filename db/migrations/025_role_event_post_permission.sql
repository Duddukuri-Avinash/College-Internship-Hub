-- Revision 025
ALTER TABLE role_permissions DROP CONSTRAINT ck_role_permissions_permission_key;

GO

DELETE FROM role_permissions WHERE permission_key = 'manage';

GO

UPDATE role_permissions
        SET is_enabled = 0
        WHERE role_name = 'student'
          AND permission_key IN ('verify', 'post', 'announce', 'export');

GO

ALTER TABLE role_permissions ADD CONSTRAINT ck_role_permissions_permission_key CHECK (permission_key IN ('verify', 'post', 'announce', 'export', 'post_events'));
