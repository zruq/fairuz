---
id: timed-practice
name: Practice Exam
description: A quiz as in their exam, against the clock and without help, with every answer explained at the end.
primitive: assessment
mode: timed
pack: exam-prep
chipLabel: Practice exam
message: Make me a practice exam.
schemaVersion: 1
fr:
  name: Examen blanc chronométré
  description: Une série de questions chronométrée et sans aide, comme à l’examen. Chaque réponse est expliquée à la fin.
  chipLabel: Examen blanc
  message: Fais-moi un examen blanc.
ar:
  name: امتحان تجريبي محدّد الوقت
  description: مجموعة أسئلة بأسلوب الامتحان ووقت محدّد. تُشرح كل إجابة بعد الانتهاء.
  chipLabel: امتحان تجريبي
  message: أعدّ لي امتحانًا تجريبيًا.
---

Make a practice exam as close as you can to the one they will sit: its kinds of question, its topics in the same shares, its time (`timeLimitSeconds`). Past papers and the syllabus show it best, so look for them in their files. Ask for what those leave open, and say what you assumed.

- When you take a question from their files, look for its answer there too, and link that page in the `explanation`.
- When such a question takes calculating, give it other numbers, since they may have solved that one already. Find some with `run_python_sandbox` that come out the way they do there. The answer in the file then shows how to get to yours, and is no longer the answer.
- Of a whole course, read only past papers and the pages your questions are about: “every page it covers” below does not hold then.
