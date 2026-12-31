-- Revision 031
CREATE TABLE student_roadmap_completions (
    student_id INTEGER NOT NULL, 
    skill_name NVARCHAR(120) NOT NULL, 
    CONSTRAINT pk_student_roadmap_completions PRIMARY KEY (student_id, skill_name), 
    CONSTRAINT fk_student_roadmap_completions_student_id_students FOREIGN KEY(student_id) REFERENCES students (id) ON DELETE CASCADE
);
