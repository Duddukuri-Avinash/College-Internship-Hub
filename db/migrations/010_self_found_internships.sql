-- Revision 010
ALTER TABLE internships ADD eligibility TEXT NULL;

GO

ALTER TABLE internships ADD created_by_student_id INTEGER NULL;

GO

ALTER TABLE internships ADD CONSTRAINT fk_internships_created_by_student_id_students FOREIGN KEY(created_by_student_id) REFERENCES students (id);

GO

CREATE INDEX ix_internships_created_by_student_id ON internships (created_by_student_id);
