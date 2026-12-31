-- Revision 014
ALTER TABLE announcements ADD created_by_admin_id INTEGER NULL;

GO

ALTER TABLE announcements ADD target_role VARCHAR(20) NOT NULL DEFAULT 'Everyone';

GO

ALTER TABLE announcements ADD target_branches NVARCHAR(max) NULL;

GO

ALTER TABLE announcements ADD target_years NVARCHAR(max) NULL;

GO

ALTER TABLE announcements ADD link VARCHAR(500) NULL;

GO

ALTER TABLE announcements ADD deadline DATETIME NULL;

GO

ALTER TABLE announcements ADD CONSTRAINT fk_announcements_created_by_admin_id_admins FOREIGN KEY(created_by_admin_id) REFERENCES admins (id);

GO

CREATE TABLE announcement_deliveries (
    id INTEGER NOT NULL IDENTITY, 
    announcement_id INTEGER NOT NULL, 
    user_id INTEGER NOT NULL, 
    notification_id INTEGER NULL, 
    email_status VARCHAR(20) NOT NULL DEFAULT 'skipped', 
    email_sent_at DATETIME NULL, 
    created_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    updated_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    PRIMARY KEY (id), 
    FOREIGN KEY(announcement_id) REFERENCES announcements (id), 
    FOREIGN KEY(notification_id) REFERENCES notifications (id), 
    FOREIGN KEY(user_id) REFERENCES users (id), 
    CONSTRAINT uq_announcement_delivery_recipient UNIQUE (announcement_id, user_id), 
    CONSTRAINT ck_announcement_deliveries_email_status CHECK (email_status IN ('sent', 'failed', 'skipped'))
);

GO

CREATE INDEX ix_announcement_deliveries_announcement_id ON announcement_deliveries (announcement_id);

GO

CREATE INDEX ix_announcement_deliveries_notification_id ON announcement_deliveries (notification_id);

GO

CREATE TABLE student_requests (
    id INTEGER NOT NULL IDENTITY, 
    student_id INTEGER NOT NULL, 
    assigned_faculty_id INTEGER NULL, 
    request_type VARCHAR(50) NOT NULL, 
    subject VARCHAR(200) NOT NULL, 
    message TEXT NOT NULL, 
    status VARCHAR(20) NOT NULL DEFAULT 'New', 
    decision VARCHAR(20) NULL, 
    reason TEXT NULL, 
    created_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    updated_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    resolved_at DATETIME NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(assigned_faculty_id) REFERENCES faculty (id), 
    FOREIGN KEY(student_id) REFERENCES students (id)
);

GO

CREATE INDEX ix_student_requests_student_id ON student_requests (student_id);

GO

CREATE INDEX ix_student_requests_assigned_faculty_id ON student_requests (assigned_faculty_id);

GO

CREATE INDEX ix_student_requests_status ON student_requests (status);

GO

CREATE TABLE student_request_messages (
    id INTEGER NOT NULL IDENTITY, 
    request_id INTEGER NOT NULL, 
    author_user_id INTEGER NOT NULL, 
    message TEXT NOT NULL, 
    created_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    PRIMARY KEY (id), 
    FOREIGN KEY(author_user_id) REFERENCES users (id), 
    FOREIGN KEY(request_id) REFERENCES student_requests (id) ON DELETE CASCADE
);

GO

CREATE INDEX ix_student_request_messages_request_id ON student_request_messages (request_id, created_at);
