-- Revision 035
ALTER TABLE student_activity_posts ADD is_hidden BIT NOT NULL DEFAULT 0;

GO

CREATE TABLE student_activity_reports (
    id INTEGER NOT NULL IDENTITY, 
    post_id INTEGER NOT NULL, 
    reporter_student_id INTEGER NOT NULL, 
    reason VARCHAR(40) NOT NULL, 
    details NVARCHAR(1000) NOT NULL DEFAULT '', 
    status VARCHAR(20) NOT NULL DEFAULT 'Pending', 
    decision VARCHAR(20) NULL, 
    review_note NVARCHAR(1000) NULL, 
    reviewed_by_user_id INTEGER NULL, 
    reported_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    reviewed_at DATETIME NULL, 
    CONSTRAINT pk_student_activity_reports PRIMARY KEY (id), 
    CONSTRAINT ck_student_activity_reports_reason CHECK (reason IN ('Spam', 'Inappropriate content', 'Misleading information', 'Other')), 
    CONSTRAINT ck_student_activity_reports_status CHECK (status IN ('Pending', 'Resolved')), 
    CONSTRAINT ck_student_activity_reports_decision CHECK (decision IS NULL OR decision IN ('Dismissed', 'Removed')), 
    CONSTRAINT fk_student_activity_reports_post_id FOREIGN KEY(post_id) REFERENCES student_activity_posts (id) ON DELETE CASCADE, 
    CONSTRAINT fk_student_activity_reports_reporter_student_id FOREIGN KEY(reporter_student_id) REFERENCES students (id) ON DELETE CASCADE, 
    CONSTRAINT fk_student_activity_reports_reviewed_by_user_id FOREIGN KEY(reviewed_by_user_id) REFERENCES users (id), 
    CONSTRAINT uq_student_activity_reports_post_reporter UNIQUE (post_id, reporter_student_id)
);

GO

CREATE INDEX ix_student_activity_reports_status_reported_at ON student_activity_reports (status, reported_at);
