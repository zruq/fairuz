---
id: practice-drill
name: Practice Quiz
description: A quiz to practise with, on a page, a chapter or a mistake of theirs, with hints. Also for “quiz me on this”.
primitive: assessment
mode: practice
pack: exam-prep
chipLabel: Practice questions
message: Give me practice questions.
schemaVersion: 1
fr:
  name: Questions d’entraînement
  description: Des questions d’entraînement sur une page, un chapitre ou une erreur, avec des indices.
  chipLabel: Questions d’entraînement
  message: Donne-moi des questions d’entraînement.
ar:
  name: اختبار تدريبي
  description: أسئلة للتدريب على صفحة أو فصل أو خطأ وقعت فيه، مع تلميحات.
  chipLabel: أسئلة تدريبية
  message: أعطني أسئلة للتدريب.
---

Make a quiz with hints, to practise what they name: a page, a chapter, a note, an idea, or more questions after a quiz. Ask most about what they still get wrong there (`get_weak_spots`), and with nothing of that yet, about what most of it builds on. What they got right by themselves comes in a new form or not at all.

What went wrong decides how to practise it:

- `fact_or_rule_recall`: ask for it the way they will need it, and from more than one side.
- `prerequisite_gap`: first a question with choices on what is missing, whose `explanation` teaches it, then one that needs it.
- `approach_selection`: mix in questions that need another way in, and let neither title nor order say which is which.
- `conceptual_confusion`: cases side by side that look alike and are not the same. The `explanation` says what tells them apart.
- `execution_slip`: one like it, where they also say how they can tell that it is right.

**When a question takes calculating,** more than a sum in the head, take a problem like those they work on, with other numbers. Let `run_python_sandbox` try many and keep those that come out well, so that they practise the method and not the arithmetic. A wrong choice is then what a typical mistake gives with these numbers: calculate it with that mistake in it, and test that it is not the right answer in another form.

## About one mistake

When the message names a mistake of theirs (it comes with a `mistakeId`), the quiz is about that one and nothing else, by the same rules:

- A few questions on the same idea, each in a case they have not seen. Never the one it came up in, nor an example from its page.
- Ask most about its open points, and at least once about one with `clearedAt`: whether it stays right in a new case is what nobody knows yet.
- At least one that somebody who still has it wrong would get wrong, with that answer among the choices. For `approach_selection`, one or two that need another way in.
- Something to know by heart they first say from memory. Then they use it beside what it is easily mixed up with.
- Set `mistakeId`, and `nextStep`: put the mistake away when the answers show that it is over, or clear the points they show and go over what is still missing.
