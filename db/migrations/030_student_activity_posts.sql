-- Revision 030
CREATE TABLE student_activity_posts (
    id INTEGER NOT NULL IDENTITY, 
    created_by_student_id INTEGER NOT NULL, 
    category VARCHAR(20) NOT NULL, 
    activity_name VARCHAR(80) NOT NULL, 
    title VARCHAR(180) NOT NULL, 
    post_type VARCHAR(20) NOT NULL, 
    description NVARCHAR(2000) NOT NULL, 
    starts_at DATETIME NOT NULL, 
    venue VARCHAR(250) NOT NULL, 
    poster_image IMAGE NULL, 
    poster_mime_type VARCHAR(30) NULL, 
    created_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    CONSTRAINT pk_student_activity_posts PRIMARY KEY (id), 
    CONSTRAINT ck_student_activity_posts_category CHECK (category IN ('sports', 'cultural')), 
    CONSTRAINT ck_student_activity_posts_post_type CHECK (post_type IN ('scheduled', 'casual')), 
    CONSTRAINT fk_student_activity_posts_created_by_student_id_students FOREIGN KEY(created_by_student_id) REFERENCES students (id)
);

GO

CREATE INDEX ix_student_activity_posts_category_starts_at ON student_activity_posts (category, starts_at);

GO

CREATE INDEX ix_student_activity_posts_created_by_student_id ON student_activity_posts (created_by_student_id);

GO

CREATE TABLE student_activity_interests (
    post_id INTEGER NOT NULL, 
    student_id INTEGER NOT NULL, 
    created_at DATETIME NOT NULL DEFAULT GETUTCDATE(), 
    CONSTRAINT pk_student_activity_interests PRIMARY KEY (post_id, student_id), 
    CONSTRAINT fk_student_activity_interests_post_id_student_activity_posts FOREIGN KEY(post_id) REFERENCES student_activity_posts (id) ON DELETE CASCADE, 
    CONSTRAINT fk_student_activity_interests_student_id_students FOREIGN KEY(student_id) REFERENCES students (id) ON DELETE CASCADE
);

GO

CREATE INDEX ix_student_activity_interests_student_id ON student_activity_interests (student_id);
