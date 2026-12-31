-- Revision 020
CREATE TABLE role_permissions (
    role_name VARCHAR(20) NOT NULL, 
    permission_key VARCHAR(30) NOT NULL, 
    is_enabled BIT NOT NULL DEFAULT 0, 
    updated_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    CONSTRAINT pk_role_permissions PRIMARY KEY (role_name, permission_key), 
    CONSTRAINT ck_role_permissions_role_name CHECK (role_name IN ('faculty', 'student')), 
    CONSTRAINT ck_role_permissions_permission_key CHECK (permission_key IN ('verify', 'post', 'announce', 'export', 'manage'))
);
