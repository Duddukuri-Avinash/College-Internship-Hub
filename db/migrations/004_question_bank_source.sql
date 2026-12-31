-- Revision 004
ALTER TABLE skill_question_banks ADD source VARCHAR(20) NOT NULL DEFAULT 'curated';

GO

declare @const_name varchar(256)
select @const_name = QUOTENAME([name]) from sys.default_constraints
where parent_object_id = object_id('skill_question_banks')
and col_name(parent_object_id, parent_column_id) = 'source'
exec('alter table skill_question_banks drop constraint ' + @const_name);
