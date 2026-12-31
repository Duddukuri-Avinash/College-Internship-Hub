-- Revision 003
ALTER TABLE verifications ADD skill VARCHAR(120) NULL;

GO

ALTER TABLE verifications ADD method VARCHAR(20) NULL;

GO

ALTER TABLE verifications ADD detail TEXT NULL;

GO

ALTER TABLE verifications ADD verified_at DATETIME NULL;

GO

CREATE UNIQUE INDEX ix_verifications_student_skill ON verifications (student_id, skill);

GO

CREATE TABLE skill_question_banks (
    id INTEGER NOT NULL IDENTITY, 
    skill VARCHAR(120) NOT NULL, 
    questions NVARCHAR(max) NOT NULL, 
    created_at DATETIME NOT NULL, 
    PRIMARY KEY (id), 
    UNIQUE (skill)
);

GO

CREATE INDEX ix_skill_question_banks_skill ON skill_question_banks (skill);

GO

CREATE TABLE skill_quiz_attempts (
    id VARCHAR(36) NOT NULL, 
    user_id INTEGER NOT NULL, 
    skill VARCHAR(120) NOT NULL, 
    answer_key NVARCHAR(max) NOT NULL, 
    expires_at DATETIME NOT NULL, 
    tab_leaves INTEGER NOT NULL DEFAULT '0', 
    submitted_at DATETIME NULL, 
    created_at DATETIME NOT NULL, 
    PRIMARY KEY (id), 
    FOREIGN KEY(user_id) REFERENCES users (id)
);

GO

CREATE INDEX ix_skill_quiz_attempts_user_id ON skill_quiz_attempts (user_id);

GO

CREATE INDEX ix_skill_quiz_attempts_skill ON skill_quiz_attempts (skill);

GO

CREATE TABLE skill_quiz_cooldowns (
    id INTEGER NOT NULL IDENTITY, 
    user_id INTEGER NOT NULL, 
    skill VARCHAR(120) NOT NULL, 
    failed_at DATETIME NOT NULL, 
    PRIMARY KEY (id), 
    CONSTRAINT uq_quiz_cooldown_user_skill UNIQUE (user_id, skill), 
    FOREIGN KEY(user_id) REFERENCES users (id)
);

GO

CREATE TABLE github_identities (
    user_id INTEGER NOT NULL, 
    github_id VARCHAR(80) NOT NULL, 
    login VARCHAR(120) NOT NULL, 
    access_token TEXT NOT NULL, 
    created_at DATETIME NOT NULL, 
    updated_at DATETIME NOT NULL, 
    PRIMARY KEY (user_id), 
    FOREIGN KEY(user_id) REFERENCES users (id), 
    UNIQUE (github_id)
);
