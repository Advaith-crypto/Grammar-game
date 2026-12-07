// Question renderers. All item types are tap-only on purpose.
import { shuffle, escapeHTML } from "./ui.js";

const INSTRUCTIONS = {
  mcq: "Choose the correct answer",
  transform: "Choose the correct rewrite",
  dialogue: "Choose the best reply",
  jumbled: "Choose the correct order",
  edit: "Tap the word that needs to change",
};

export function renderQuiz(mount, item, options = {}) {
  const { mode = "practice", onAnswer, onNext, nextLabel = "Continue" } = options;
  const boss = mode === "boss";
  mount.replaceChildren();

  const card = document.createElement("section");
  card.className = "question-card";

  const label = document.createElement("div");
  label.className = "question-label";
  label.textContent = INSTRUCTIONS[item.type] ?? "Choose the correct answer";
  card.append(label);

  if (item.type === "edit") {
    renderEdit(card, item, { boss, onAnswer, onNext, nextLabel });
  } else {
    renderChoice(card, item, { boss, onAnswer, onNext, nextLabel });
  }

  mount.append(card);
}

function renderChoice(card, item, { boss, onAnswer, onNext, nextLabel }) {
  const stem = document.createElement("p");
  stem.className = "question-text";
  stem.innerHTML = escapeHTML(item.stem).replace(/_{2,}/g, '<span class="blank"></span>');
  card.append(stem);

  const list = document.createElement("div");
  list.className = "options";
  list.setAttribute("role", "group");
  card.append(list);

  const correctText = item.options[item.answer];
  const shuffled = shuffle(item.options.map((text, index) => ({ text, correct: index === item.answer })));
  const buttons = [];
  let answered = false;

  shuffled.forEach((option, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "option";
    button.dataset.correct = option.correct ? "1" : "0";

    const key = document.createElement("span");
    key.className = "key";
    key.textContent = String.fromCharCode(65 + index);
    const text = document.createElement("span");
    text.textContent = option.text;
    button.append(key, text);

    button.addEventListener("click", () => {
      if (answered) return;
      answered = true;
      const isCorrect = option.text === correctText;
      buttons.forEach((b) => {
        b.disabled = true;
        if (boss) return;
        if (b.dataset.correct === "1") b.classList.add("correct");
        else if (b === button) b.classList.add("wrong");
        else b.classList.add("dim");
      });

      if (!boss) {
        showFeedback(card, {
          correct: isCorrect,
          explanation: item.explanation,
          answer: isCorrect ? null : correctText,
        });
      }

      appendContinue(card, { boss, onNext, nextLabel });
      onAnswer?.(isCorrect);
    });

    buttons.push(button);
    list.append(button);
  });
}

function renderEdit(card, item, { boss, onAnswer, onNext, nextLabel }) {
  const passage = document.createElement("p");
  passage.className = "passage question-text";

  const hint = document.createElement("p");
  hint.className = "hint-line";
  hint.textContent = "One word in this sentence is wrong.";

  const tokens = item.passage.split(/(\s+)/);
  const wordSpans = [];
  const errorNorm = normalizeWord(item.errorWord);
  let wrongTaps = 0;
  let forced = false;
  let solved = false;
  let answered = false;

  for (const token of tokens) {
    if (/^\s+$/.test(token)) {
      passage.append(document.createTextNode(token));
      continue;
    }
    const span = document.createElement("span");
    span.className = "w";
    span.setAttribute("role", "button");
    span.tabIndex = 0;
    span.textContent = token;
    span.dataset.norm = normalizeWord(token);
    span.addEventListener("click", () => pickWord(span));
    span.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        pickWord(span);
      }
    });
    wordSpans.push(span);
    passage.append(span);
  }

  card.append(passage, hint);

  const optionHost = document.createElement("div");
  card.append(optionHost);

  function pickWord(span) {
    if (solved || answered) return;
    if (span.dataset.norm === errorNorm) {
      solved = true;
      span.classList.add("found");
      hint.textContent = "That is the word. Now choose the correction.";
      revealCorrections();
      return;
    }
    span.classList.add("tried");
    wrongTaps += 1;
    if (wrongTaps >= 2) {
      forced = true;
      solved = true;
      for (const word of wordSpans) {
        if (word.dataset.norm === errorNorm) word.classList.add("found");
      }
      hint.textContent = "The word to change is highlighted. Two wrong taps count as a miss.";
      revealCorrections();
    } else {
      hint.textContent =
        "That word is correct here. Read the sentence again and look for the grammar error.";
    }
  }

  function revealCorrections() {
    if (optionHost.childElementCount) return;
    const correctText = item.options[item.answer];
    const list = document.createElement("div");
    list.className = "options";
    const buttons = [];
    const shuffled = shuffle(item.options.map((text, index) => ({ text, correct: index === item.answer })));

    shuffled.forEach((option, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "option";
      button.dataset.correct = option.correct ? "1" : "0";
      const key = document.createElement("span");
      key.className = "key";
      key.textContent = String.fromCharCode(65 + index);
      const text = document.createElement("span");
      text.textContent = option.text;
      button.append(key, text);

      button.addEventListener("click", () => {
        if (answered) return;
        answered = true;
        const isCorrect = option.text === correctText && !forced;
        buttons.forEach((b) => {
          b.disabled = true;
          if (boss) return;
          if (b.dataset.correct === "1") b.classList.add("correct");
          else if (b === button) b.classList.add("wrong");
          else b.classList.add("dim");
        });
        wordSpans.forEach((word) => {
          word.tabIndex = -1;
          word.style.pointerEvents = "none";
        });

        if (!boss) {
          showFeedback(card, {
            correct: isCorrect,
            explanation: forced
              ? `A miss this time. ${item.explanation}`
              : item.explanation,
            answer: isCorrect ? null : correctText,
            corrected: correctSentence(item.passage, item.errorWord, correctText),
          });
        }

        appendContinue(card, { boss, onNext, nextLabel });
        onAnswer?.(isCorrect);
      });
      buttons.push(button);
      list.append(button);
    });

    optionHost.append(list);
  }
}

function appendContinue(card, { boss, onNext, nextLabel }) {
  const row = document.createElement("div");
  row.className = "continue-row";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn-primary btn-block";
  button.textContent = nextLabel;
  button.addEventListener("click", () => {
    button.disabled = true;
    onNext?.();
  });
  row.append(button);
  card.append(row);
  button.focus({ preventScroll: true });
}

function showFeedback(card, { correct, explanation, answer, corrected }) {
  const box = document.createElement("div");
  box.className = `feedback ${correct ? "ok" : "bad"}`;
  const title = document.createElement("div");
  title.className = "fb-title";
  title.textContent = correct ? "✓ Correct" : "✕ Not quite";
  const body = document.createElement("p");
  body.textContent = explanation;
  box.append(title, body);
  if (corrected) {
    const line = document.createElement("div");
    line.className = "answer-line";
    line.textContent = corrected;
    box.append(line);
  }
  if (answer) {
    const line = document.createElement("div");
    line.className = "answer-line";
    line.textContent = `Answer: ${answer}`;
    box.append(line);
  }
  card.append(box);
}

function normalizeWord(word) {
  return String(word)
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/[^a-z']/g, "");
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function correctSentence(passage, wrong, right) {
  return passage.replace(new RegExp(escapeRegExp(wrong), "i"), right);
}
