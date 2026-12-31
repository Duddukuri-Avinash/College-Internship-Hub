-- Revision 038
CREATE TABLE student_event_attendance (
    post_id INTEGER NOT NULL, 
    student_id INTEGER NOT NULL, 
    marked_by_user_id INTEGER NOT NULL, 
    created_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    CONSTRAINT pk_student_event_attendance PRIMARY KEY (post_id, student_id), 
    CONSTRAINT fk_student_event_attendance_post_id FOREIGN KEY(post_id) REFERENCES student_event_posts (id) ON DELETE CASCADE, 
    CONSTRAINT fk_student_event_attendance_student_id FOREIGN KEY(student_id) REFERENCES students (id) ON DELETE CASCADE, 
    CONSTRAINT fk_student_event_attendance_marked_by_user_id FOREIGN KEY(marked_by_user_id) REFERENCES users (id)
);

GO

CREATE INDEX ix_student_event_attendance_student_id ON student_event_attendance (student_id);
