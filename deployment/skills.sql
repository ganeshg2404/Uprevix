-- Uprevix public skills catalog only
-- Import into a newly initialized database.

START TRANSACTION;

INSERT INTO skills (id, name, category, description) VALUES
(1, 'Python Programming', 'Programming', 'Learn Python programming fundamentals.'),
(2, 'Java Programming', 'Programming', 'Learn Java and object-oriented programming.'),
(3, 'JavaScript', 'Programming', 'Build interactive web applications.'),
(4, 'HTML & CSS', 'Programming', 'Create responsive and modern websites.'),
(5, 'React Development', 'Programming', 'Build component-based web applications.'),
(6, 'Node.js', 'Programming', 'Develop backend servers and APIs.'),
(7, 'Web Development', 'Programming', 'Learn modern full-stack web development.'),
(8, 'Data Science', 'Technology', 'Learn data analysis and visualization.'),
(9, 'AI & Machine Learning', 'Technology', 'Explore artificial intelligence and ML.'),
(10, 'Database Management', 'Technology', 'Learn database design and management.'),
(11, 'SQL', 'Technology', 'Learn relational database queries.'),
(12, 'Cloud Computing', 'Technology', 'Understand cloud infrastructure.'),
(13, 'AWS', 'Technology', 'Learn Amazon Web Services fundamentals.'),
(14, 'DevOps Fundamentals', 'Technology', 'Learn software delivery and automation.'),
(15, 'UI/UX Design', 'Design', 'Design user-friendly digital experiences.'),
(16, 'Graphic Design', 'Design', 'Learn visual communication and design.'),
(17, 'Figma', 'Design', 'Create interface designs and prototypes.'),
(18, 'English Communication', 'Languages', 'Improve English communication skills.'),
(19, 'Spanish Language', 'Languages', 'Learn Spanish language fundamentals.'),
(20, 'Photography', 'Creative', 'Learn photography and composition.'),
(21, 'Video Editing', 'Creative', 'Learn video editing techniques.'),
(22, 'Creative Writing', 'Creative', 'Develop creative storytelling skills.'),
(23, 'Guitar', 'Music', 'Learn guitar fundamentals.'),
(24, 'Piano', 'Music', 'Learn piano and music fundamentals.'),
(25, 'Music Production', 'Music', 'Learn digital music production.'),
(26, 'Yoga & Mindfulness', 'Fitness', 'Explore gentle movement and mindfulness.'),
(27, 'Sports Fundamentals', 'Fitness', 'Understand sports fundamentals.');

COMMIT;
