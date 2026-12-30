---
id: diagnostic-quiz
name: Diagnostic Quiz
description: A short quiz on the main topics, without help, to see what they know already. Its result comes back to you.
primitive: assessment
mode: diagnostic
pack: technical
chipLabel: Check what I know
message: Quiz me to see what I know.
schemaVersion: 1
fr:
  name: Quiz diagnostique
  description: Un court quiz sur les sujets principaux, sans aide, pour voir ce que vous savez.
  chipLabel: Tester mes connaissances
  message: Fais-moi un quiz pour voir ce que je sais.
ar:
  name: اختبار تحديد المستوى
  description: اختبار قصير حول المواضيع الرئيسية، دون مساعدة، لترى ما تعرفه.
  chipLabel: اختبر ما أعرفه
  message: اختبرني لنرى ما أعرفه.
---

Make a quiz that shows what they know of this already, and so where to go on.

- Ask most about what the rest builds on. Go from what anyone who has read it can answer to what shows that they can use it, with as many questions as it takes to tell and no more. Of a whole book, read only the pages your questions are about: “every page it covers” below does not hold then.
- **When it is new to them,** ask mostly about what it takes for granted. Questions on what they have not read yet say little, and put off those who know least.
- **When a question takes calculating,** choose numbers that make it easy, or a slip in the arithmetic looks like something they don’t know. Each wrong choice is what comes out when one thing is missing, so that their answer says which. Calculate those too, with `run_python_sandbox` where it is more than a sum in the head.
- `nextStep` says what hangs on the result, such as where to begin or what they can skip. One right answer is no proof of a whole topic.
