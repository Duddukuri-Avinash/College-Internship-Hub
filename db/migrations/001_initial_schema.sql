-- Revision 001
CREATE TABLE users (
    id INTEGER NOT NULL IDENTITY, 
    email VARCHAR(255) NOT NULL, 
    password_hash VARCHAR(255) NULL, 
    first_name VARCHAR(100) NOT NULL, 
    last_name VARCHAR(100) NOT NULL, 
    role VARCHAR(20) NOT NULL, 
    is_active BIT NOT NULL DEFAULT 1, 
    is_email_verified BIT NOT NULL DEFAULT 0, 
    is_first_login BIT NOT NULL DEFAULT 1, 
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (id), 
    UNIQUE (email)
);

GO

CREATE INDEX ix_users_id ON users (id);

GO

CREATE UNIQUE INDEX ix_users_email ON users (email);

GO

CREATE TABLE departments (
    id INTEGER NOT NULL IDENTITY, 
    name VARCHAR(120) NOT NULL, 
    code VARCHAR(20) NOT NULL, 
    description TEXT NULL, 
    is_active BIT NOT NULL DEFAULT 1, 
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (id), 
    UNIQUE (name), 
    UNIQUE (code)
);

GO

CREATE INDEX ix_departments_id ON departments (id);

GO

CREATE TABLE faculty (
    id INTEGER NOT NULL IDENTITY, 
    user_id INTEGER NOT NULL, 
    department_id INTEGER NULL, 
    employee_id VARCHAR(50) NOT NULL, 
    designation VARCHAR(150) NOT NULL, 
    is_verified BIT NOT NULL DEFAULT 0, 
    is_active BIT NOT NULL DEFAULT 1, 
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (id), 
    FOREIGN KEY(department_id) REFERENCES departments (id), 
    FOREIGN KEY(user_id) REFERENCES users (id), 
    UNIQUE (employee_id), 
    UNIQUE (user_id)
);

GO

CREATE INDEX ix_faculty_id ON faculty (id);

GO

CREATE UNIQUE INDEX ix_faculty_employee_id ON faculty (employee_id);

GO

CREATE TABLE admins (
    id INTEGER NOT NULL IDENTITY, 
    user_id INTEGER NOT NULL, 
    department_id INTEGER NULL, 
    employee_id VARCHAR(50) NOT NULL, 
    designation VARCHAR(150) NOT NULL, 
    is_active BIT NOT NULL DEFAULT 1, 
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (id), 
    FOREIGN KEY(department_id) REFERENCES departments (id), 
    FOREIGN KEY(user_id) REFERENCES users (id), 
    UNIQUE (employee_id), 
    UNIQUE (user_id)
);

GO

CREATE INDEX ix_admins_id ON admins (id);

GO

CREATE TABLE students (
    id INTEGER NOT NULL IDENTITY, 
    user_id INTEGER NOT NULL, 
    department_id INTEGER NULL, 
    mentor_id INTEGER NULL, 
    roll_number VARCHAR(30) NOT NULL, 
    year INTEGER NOT NULL, 
    section VARCHAR(10) NULL, 
    cgpa FLOAT NULL, 
    profile_completion INTEGER NOT NULL DEFAULT 0, 
    readiness_score INTEGER NOT NULL DEFAULT 0, 
    phone VARCHAR(30) NULL, 
    dob DATETIME NULL, 
    gender VARCHAR(20) NULL, 
    address TEXT NULL, 
    about TEXT NULL, 
    resume_file_name VARCHAR(255) NULL, 
    resume_updated_at DATETIME NULL, 
    is_active BIT NOT NULL DEFAULT 1, 
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (id), 
    FOREIGN KEY(department_id) REFERENCES departments (id), 
    FOREIGN KEY(mentor_id) REFERENCES faculty (id), 
    FOREIGN KEY(user_id) REFERENCES users (id), 
    UNIQUE (user_id), 
    UNIQUE (roll_number)
);

GO

CREATE INDEX ix_students_id ON students (id);

GO

CREATE UNIQUE INDEX ix_students_roll_number ON students (roll_number);

GO

CREATE TABLE internships (
    id INTEGER NOT NULL IDENTITY, 
    department_id INTEGER NULL, 
    created_by_faculty_id INTEGER NULL, 
    company VARCHAR(200) NOT NULL, 
    role VARCHAR(200) NOT NULL, 
    description TEXT NULL, 
    source VARCHAR(30) NOT NULL DEFAULT 'College Opportunity', 
    mode VARCHAR(30) NOT NULL DEFAULT 'Hybrid', 
    location VARCHAR(200) NOT NULL DEFAULT 'Remote', 
    duration VARCHAR(100) NOT NULL DEFAULT '8 weeks', 
    stipend INTEGER NULL, 
    deadline DATETIME NULL, 
    min_cgpa FLOAT NULL, 
    min_year INTEGER NULL, 
    max_year INTEGER NULL, 
    skills NVARCHAR(max) NOT NULL, 
    branches NVARCHAR(max) NOT NULL, 
    years NVARCHAR(max) NOT NULL, 
    match_score INTEGER NULL, 
    link VARCHAR(500) NULL, 
    is_active BIT NOT NULL DEFAULT 1, 
    is_verified BIT NOT NULL DEFAULT 1, 
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (id), 
    FOREIGN KEY(created_by_faculty_id) REFERENCES faculty (id), 
    FOREIGN KEY(department_id) REFERENCES departments (id)
);

GO

CREATE INDEX ix_internships_id ON internships (id);

GO

CREATE TABLE internship_applications (
    id INTEGER NOT NULL IDENTITY, 
    student_id INTEGER NOT NULL, 
    internship_id INTEGER NOT NULL, 
    status VARCHAR(30) NOT NULL DEFAULT 'Saved', 
    note TEXT NULL, 
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (id), 
    FOREIGN KEY(internship_id) REFERENCES internships (id), 
    FOREIGN KEY(student_id) REFERENCES students (id), 
    CONSTRAINT uq_student_internship UNIQUE (student_id, internship_id)
);

GO

CREATE INDEX ix_internship_applications_id ON internship_applications (id);

GO

CREATE TABLE documents (
    id INTEGER NOT NULL IDENTITY, 
    student_id INTEGER NULL, 
    internship_id INTEGER NULL, 
    document_type VARCHAR(60) NOT NULL, 
    title VARCHAR(200) NOT NULL, 
    file_name VARCHAR(255) NOT NULL, 
    storage_key VARCHAR(500) NULL, 
    mime_type VARCHAR(100) NULL, 
    file_size_bytes INTEGER NULL, 
    status VARCHAR(40) NOT NULL DEFAULT 'pending', 
    uploaded_by VARCHAR(80) NULL, 
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (id), 
    FOREIGN KEY(internship_id) REFERENCES internships (id), 
    FOREIGN KEY(student_id) REFERENCES students (id)
);

GO

CREATE INDEX ix_documents_id ON documents (id);

GO

CREATE TABLE verifications (
    id INTEGER NOT NULL IDENTITY, 
    student_id INTEGER NULL, 
    document_id INTEGER NULL, 
    reviewer_id INTEGER NULL, 
    decision VARCHAR(40) NOT NULL DEFAULT 'pending', 
    notes TEXT NULL, 
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (id), 
    FOREIGN KEY(document_id) REFERENCES documents (id), 
    FOREIGN KEY(reviewer_id) REFERENCES faculty (id), 
    FOREIGN KEY(student_id) REFERENCES students (id)
);

GO

CREATE INDEX ix_verifications_id ON verifications (id);

GO

CREATE TABLE experiences (
    id INTEGER NOT NULL IDENTITY, 
    student_id INTEGER NOT NULL, 
    company VARCHAR(150) NOT NULL, 
    role VARCHAR(150) NOT NULL, 
    duration VARCHAR(100) NOT NULL, 
    internship_type VARCHAR(40) NOT NULL DEFAULT 'College Opportunity', 
    skills_used NVARCHAR(max) NOT NULL, 
    project_summary TEXT NULL, 
    what_learned TEXT NULL, 
    interview_process TEXT NULL, 
    challenges TEXT NULL, 
    recommendation TEXT NULL, 
    rating FLOAT NULL, 
    status VARCHAR(30) NOT NULL DEFAULT 'pending', 
    approved_by INTEGER NULL, 
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (id), 
    FOREIGN KEY(approved_by) REFERENCES faculty (id), 
    FOREIGN KEY(student_id) REFERENCES students (id)
);

GO

CREATE INDEX ix_experiences_id ON experiences (id);

GO

CREATE TABLE notifications (
    id INTEGER NOT NULL IDENTITY, 
    user_id INTEGER NULL, 
    student_id INTEGER NULL, 
    faculty_id INTEGER NULL, 
    title VARCHAR(200) NOT NULL, 
    body TEXT NOT NULL, 
    notification_type VARCHAR(40) NOT NULL DEFAULT 'info', 
    is_read BIT NOT NULL DEFAULT 0, 
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (id), 
    FOREIGN KEY(faculty_id) REFERENCES faculty (id), 
    FOREIGN KEY(student_id) REFERENCES students (id), 
    FOREIGN KEY(user_id) REFERENCES users (id)
);

GO

CREATE INDEX ix_notifications_id ON notifications (id);

GO

CREATE TABLE announcements (
    id INTEGER NOT NULL IDENTITY, 
    department_id INTEGER NULL, 
    created_by_faculty_id INTEGER NULL, 
    title VARCHAR(200) NOT NULL, 
    body TEXT NOT NULL, 
    audience_scope VARCHAR(50) NOT NULL DEFAULT 'department', 
    target_year INTEGER NULL, 
    target_section VARCHAR(10) NULL, 
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (id), 
    FOREIGN KEY(created_by_faculty_id) REFERENCES faculty (id), 
    FOREIGN KEY(department_id) REFERENCES departments (id)
);

GO

CREATE INDEX ix_announcements_id ON announcements (id);

GO

CREATE TABLE audit_logs (
    id INTEGER NOT NULL IDENTITY, 
    actor_user_id INTEGER NULL, 
    actor_role VARCHAR(30) NOT NULL, 
    action VARCHAR(200) NOT NULL, 
    target_type VARCHAR(80) NULL, 
    target_id VARCHAR(80) NULL, 
    details TEXT NULL, 
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (id), 
    FOREIGN KEY(actor_user_id) REFERENCES users (id)
);

GO

CREATE INDEX ix_audit_logs_id ON audit_logs (id);

GO

CREATE TABLE settings (
    id INTEGER NOT NULL IDENTITY, 
    [key] VARCHAR(120) NOT NULL, 
    value VARCHAR(255) NOT NULL, 
    category VARCHAR(80) NOT NULL DEFAULT 'general', 
    description TEXT NULL, 
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, 
    PRIMARY KEY (id), 
    UNIQUE ([key])
);

GO

CREATE INDEX ix_settings_id ON settings (id);

GO

CREATE UNIQUE INDEX ix_settings_key ON settings ([key]);
