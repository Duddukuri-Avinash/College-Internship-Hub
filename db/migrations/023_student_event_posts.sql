-- Revision 023
CREATE TABLE student_event_posts (
    id INTEGER NOT NULL IDENTITY, 
    created_by_student_id INTEGER NOT NULL, 
    type VARCHAR(20) NOT NULL, 
    title VARCHAR(200) NOT NULL, 
    poster_image IMAGE NOT NULL, 
    poster_mime_type VARCHAR(30) NOT NULL, 
    other_colleges_can_participate BIT NOT NULL DEFAULT 0, 
    created_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    CONSTRAINT pk_student_event_posts PRIMARY KEY (id), 
    CONSTRAINT ck_student_event_posts_type CHECK (type IN ('contest', 'event')), 
    CONSTRAINT fk_student_event_posts_created_by_student_id_students FOREIGN KEY(created_by_student_id) REFERENCES students (id)
);

GO

CREATE INDEX ix_student_event_posts_type_created ON student_event_posts (type, created_at);

GO

CREATE TABLE student_event_post_branches (
    post_id INTEGER NOT NULL, 
    branch_code VARCHAR(20) NOT NULL, 
    CONSTRAINT pk_student_event_post_branches PRIMARY KEY (post_id, branch_code), 
    CONSTRAINT fk_student_event_post_branches_post_id_student_event_posts FOREIGN KEY(post_id) REFERENCES student_event_posts (id) ON DELETE CASCADE
);
