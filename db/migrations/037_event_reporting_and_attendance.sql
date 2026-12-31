-- Revision 037
ALTER TABLE student_event_posts ADD event_date DATETIME NULL;

GO

CREATE INDEX ix_student_event_posts_type_event_date ON student_event_posts (type, event_date);

GO

CREATE TABLE hackathon_interests (
    hackathon_id INTEGER NOT NULL, 
    student_id INTEGER NOT NULL, 
    created_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    CONSTRAINT pk_hackathon_interests PRIMARY KEY (hackathon_id, student_id), 
    CONSTRAINT fk_hackathon_interests_hackathon_id FOREIGN KEY(hackathon_id) REFERENCES hackathons (id) ON DELETE CASCADE, 
    CONSTRAINT fk_hackathon_interests_student_id FOREIGN KEY(student_id) REFERENCES students (id) ON DELETE CASCADE
);

GO

CREATE INDEX ix_hackathon_interests_student_id ON hackathon_interests (student_id);

GO

CREATE TABLE student_activity_attendance (
    post_id INTEGER NOT NULL, 
    student_id INTEGER NOT NULL, 
    marked_by_user_id INTEGER NOT NULL, 
    created_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    CONSTRAINT pk_student_activity_attendance PRIMARY KEY (post_id, student_id), 
    CONSTRAINT fk_student_activity_attendance_post_id FOREIGN KEY(post_id) REFERENCES student_activity_posts (id) ON DELETE CASCADE, 
    CONSTRAINT fk_student_activity_attendance_student_id FOREIGN KEY(student_id) REFERENCES students (id) ON DELETE CASCADE, 
    CONSTRAINT fk_student_activity_attendance_marked_by_user_id FOREIGN KEY(marked_by_user_id) REFERENCES users (id)
);

GO

CREATE INDEX ix_student_activity_attendance_student_id ON student_activity_attendance (student_id);

GO

CREATE TABLE hackathon_attendance (
    hackathon_id INTEGER NOT NULL, 
    student_id INTEGER NOT NULL, 
    marked_by_user_id INTEGER NOT NULL, 
    created_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    CONSTRAINT pk_hackathon_attendance PRIMARY KEY (hackathon_id, student_id), 
    CONSTRAINT fk_hackathon_attendance_hackathon_id FOREIGN KEY(hackathon_id) REFERENCES hackathons (id) ON DELETE CASCADE, 
    CONSTRAINT fk_hackathon_attendance_student_id FOREIGN KEY(student_id) REFERENCES students (id) ON DELETE CASCADE, 
    CONSTRAINT fk_hackathon_attendance_marked_by_user_id FOREIGN KEY(marked_by_user_id) REFERENCES users (id)
);

GO

CREATE INDEX ix_hackathon_attendance_student_id ON hackathon_attendance (student_id);
