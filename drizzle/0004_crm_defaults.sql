INSERT INTO pipeline_stage (name, color, position, kind)
SELECT * FROM (VALUES
  ('Новая', 'slate', 0, 'open'),
  ('Переговоры', 'blue', 1, 'open'),
  ('Предложение', 'violet', 2, 'open'),
  ('Счёт выставлен', 'amber', 3, 'open'),
  ('Успешно', 'emerald', 4, 'won'),
  ('Проиграна', 'rose', 5, 'lost')
) AS v(name, color, position, kind)
WHERE NOT EXISTS (SELECT 1 FROM pipeline_stage);
--> statement-breakpoint
INSERT INTO dictionary_item (dictionary, value, position)
SELECT * FROM (VALUES
  ('client_source', 'Сайт', 0), ('client_source', 'Рекомендация', 1), ('client_source', 'Звонок', 2),
  ('client_source', 'Почта', 3), ('client_source', 'Telegram', 4), ('client_source', 'Выставка', 5)
) AS v(dictionary, value, position)
WHERE NOT EXISTS (SELECT 1 FROM dictionary_item WHERE dictionary = 'client_source');
