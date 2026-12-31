-- Revision 008
EXEC sp_rename 'notifications.body', message, 'COLUMN';

GO

ALTER TABLE notifications ALTER COLUMN notification_type VARCHAR(50) NOT NULL;

GO

EXEC sp_rename 'notifications.notification_type', type, 'COLUMN';

GO

ALTER TABLE notifications ADD category VARCHAR(30) NOT NULL DEFAULT 'account';

GO

ALTER TABLE notifications ADD link VARCHAR(500) NULL;

GO

ALTER TABLE notifications ADD read_at DATETIME NULL;

GO

ALTER TABLE notifications ADD metadata_json NVARCHAR(max) NULL;

GO

ALTER TABLE notifications ADD dedupe_key VARCHAR(160) NULL;

GO

UPDATE n
        SET user_id = COALESCE(s.user_id, f.user_id)
        FROM notifications n
        LEFT JOIN students s ON s.id = n.student_id
        LEFT JOIN faculty f ON f.id = n.faculty_id
        WHERE n.user_id IS NULL AND COALESCE(s.user_id, f.user_id) IS NOT NULL;

GO

UPDATE notifications
        SET category = CASE LOWER(type)
            WHEN 'application' THEN 'applications'
            WHEN 'experience' THEN 'experiences'
            WHEN 'verification' THEN 'experiences'
            WHEN 'internship' THEN 'internships'
            WHEN 'announcement' THEN 'announcements'
            WHEN 'question' THEN 'questions'
            ELSE 'account'
        END,
        read_at = CASE WHEN is_read = 1 THEN created_at ELSE NULL END;

GO

CREATE INDEX ix_notifications_user_read_created ON notifications (user_id, is_read, created_at);

GO

CREATE UNIQUE INDEX uq_notifications_user_dedupe ON notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

GO

CREATE TABLE notification_preferences (
    user_id INTEGER NOT NULL, 
    in_app_enabled BIT NOT NULL DEFAULT 1, 
    email_enabled BIT NOT NULL DEFAULT 1, 
    applications BIT NOT NULL DEFAULT 1, 
    experiences BIT NOT NULL DEFAULT 1, 
    internships BIT NOT NULL DEFAULT 1, 
    announcements BIT NOT NULL DEFAULT 1, 
    questions BIT NOT NULL DEFAULT 1, 
    account BIT NOT NULL DEFAULT 1, 
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (user_id), 
    FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);
