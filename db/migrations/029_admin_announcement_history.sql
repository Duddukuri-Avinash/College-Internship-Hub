-- Revision 029
CREATE TABLE admin_announcement_history (
    id INTEGER NOT NULL IDENTITY, 
    created_by_user_id INTEGER NULL, 
    title VARCHAR(200) NOT NULL, 
    message NTEXT NOT NULL, 
    link VARCHAR(500) NULL, 
    audience VARCHAR(1000) NOT NULL, 
    dedupe_key VARCHAR(160) NOT NULL, 
    status VARCHAR(20) NOT NULL, 
    recipients INTEGER NOT NULL DEFAULT '0', 
    in_app_saved INTEGER NOT NULL DEFAULT '0', 
    emails_sent INTEGER NOT NULL DEFAULT '0', 
    emails_failed INTEGER NOT NULL DEFAULT '0', 
    created_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    CONSTRAINT pk_admin_announcement_history PRIMARY KEY (id), 
    CONSTRAINT fk_admin_announcement_history_created_by_user_id FOREIGN KEY(created_by_user_id) REFERENCES users (id), 
    CONSTRAINT uq_admin_announcement_history_dedupe_key UNIQUE (dedupe_key)
);
