// Question renderers. All item types are tap-only on purpose.
import { shuffle, escapeHTML } from "./ui.js";
import { celebrate, stopCelebration } from "./celebrate.js";

const INSTRUCTIONS = {
  mcq: "Choose the correct answer",
  transform: "Choose the correct rewrite",
  dialogue: "Choose the best reply",
  jumbled: "Choose the correct order",
  edit: "Tap the word that needs to change",
};

const QUESTION_SECONDS = 60;
const SPEED_TIERS = [
  { max: 10, level: "Outstanding!", message: "Lightning-fast! Excellent work!" },
  { max: 20, level: "Excellent!", message: "Brilliant! You answered quickly!" },
  { max: 30, level: "Very Good!", message: "Great job! Keep it up!" },
  { max: 40, level: "Good!", message: "Well done! You're improving!" },
  { max: 50, level: "Nice Work!", message: "Good effort! Keep practising!" },
  { max: 59, level: "Correct!", message: "You made it just in time!" },
];
let timerStop = null;
let secondsLeft = QUESTION_SECONDS;

function secondsTaken() {
  return Math.min(59, Math.max(0, Math.round(QUESTION_SECONDS - secondsLeft)));
}

function speedFeedback(taken) {
  return SPEED_TIERS.find((tier) => taken <= tier.max) ?? SPEED_TIERS[SPEED_TIERS.length - 1];
}

function startTimer(card, onTimeout) {
  stopTimer();
  const label = card.querySelector(".question-label");
  if (!label) return;

  const top = document.createElement("div");
  top.className = "q-top";
  label.replaceWith(top);

  const pill = document.createElement("div");
  pill.className = "q-timer";
  pill.setAttribute("role", "timer");
  pill.setAttribute("aria-label", "Time left for this question");
  pill.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span>1:00</span>';
  const text = pill.querySelector("span");
  top.append(label, pill);

  let remaining = QUESTION_SECONDS;
  secondsLeft = remaining;
  const paint = () => {
    secondsLeft = remaining;
    text.textContent = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`;
    pill.classList.toggle("warn", remaining <= 10);
  };
  paint();

  const id = setInterval(() => {
    if (!card.isConnected) {
      stopTimer();
      return;
    }
    remaining -= 1;
    paint();
    if (remaining <= 0) {
      stopTimer();
      onTimeout?.();
    }
  }, 1000);

  const stop = () => {
    clearInterval(id);
    if (timerStop === stop) timerStop = null;
  };
  timerStop = stop;
}

function stopTimer() {
  if (!timerStop) return;
  const stop = timerStop;
  timerStop = null;
  stop();
}

export function renderQuiz(mount, item, options = {}) {
  const { mode = "practice", lesson = null, onAnswer, onNext, nextLabel = "Continue" } = options;
  const boss = mode === "boss";
  stopCelebration();
  mount.replaceChildren();

  const card = document.createElement("section");
  card.className = "question-card";

  const label = document.createElement("div");
  label.className = "question-label";
  label.textContent = INSTRUCTIONS[item.type] ?? "Choose the correct answer";
  card.append(label);

  let handleTimeout = null;
  if (item.type === "edit") {
    handleTimeout = renderEdit(card, item, { boss, lesson, onAnswer, onNext, nextLabel });
  } else {
    handleTimeout = renderChoice(card, item, { boss, lesson, onAnswer, onNext, nextLabel });
  }

  mount.append(card);
  startTimer(card, handleTimeout);
}

function renderChoice(card, item, { boss, lesson, onAnswer, onNext, nextLabel }) {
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
      const taken = secondsTaken();
      stopTimer();
      const isCorrect = option.text === correctText;
      if (isCorrect) celebrate(taken);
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
          taken,
          explanation: item.explanation,
          lesson,
          type: item.type,
          stem: item.stem,
          chosen: option.text,
          answer: correctText,
        });
      }

      appendContinue(card, { boss, onNext, nextLabel });
      onAnswer?.(isCorrect);
    });

    buttons.push(button);
    list.append(button);
  });

  return () => {
    if (answered) return;
    answered = true;
    buttons.forEach((b) => {
      b.disabled = true;
      if (!boss) {
        if (b.dataset.correct === "1") b.classList.add("correct");
        else b.classList.add("dim");
      }
    });

    if (!boss) {
      showFeedback(card, {
        correct: false,
        timedOut: true,
        explanation: item.explanation,
        lesson,
        type: item.type,
        stem: item.stem,
        chosen: null,
        answer: correctText,
      });
    }

    appendContinue(card, { boss, onNext, nextLabel });
    onAnswer?.(false);
  };
}

function renderEdit(card, item, { boss, lesson, onAnswer, onNext, nextLabel }) {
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
  let optionButtons = [];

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
        const taken = secondsTaken();
        stopTimer();
        const isCorrect = option.text === correctText && !forced;
        if (isCorrect) celebrate(taken);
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
            taken,
            explanation: forced
              ? `A miss this time. ${item.explanation}`
              : item.explanation,
            lesson,
            type: "edit",
            stem: item.passage,
            chosen: option.text,
            answer: correctText,
            original: item.passage,
            errorWord: item.errorWord,
            corrected: correctSentence(item.passage, item.errorWord, correctText),
          });
        }

        appendContinue(card, { boss, onNext, nextLabel });
        onAnswer?.(isCorrect);
      });
      buttons.push(button);
      list.append(button);
    });

    optionButtons = buttons;
    optionHost.append(list);
  }

  return () => {
    if (answered) return;
    answered = true;
    forced = true;
    solved = true;
    for (const word of wordSpans) {
      if (word.dataset.norm === errorNorm) word.classList.add("found");
      word.style.pointerEvents = "none";
      word.tabIndex = -1;
    }
    hint.textContent = "Time's up. The word to change is highlighted.";
    revealCorrections();
    const correctText = item.options[item.answer];
    optionButtons.forEach((b) => {
      b.disabled = true;
      if (!boss) {
        if (b.dataset.correct === "1") b.classList.add("correct");
        else b.classList.add("dim");
      }
    });

    if (!boss) {
      showFeedback(card, {
        correct: false,
        timedOut: true,
        explanation: item.explanation,
        lesson,
        type: "edit",
        stem: item.passage,
        chosen: null,
        answer: correctText,
        original: item.passage,
        errorWord: item.errorWord,
        corrected: correctSentence(item.passage, item.errorWord, correctText),
      });
    }

    appendContinue(card, { boss, onNext, nextLabel });
    onAnswer?.(false);
  };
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

function showFeedback(card, { correct, timedOut = false, taken = null, explanation, lesson, type, stem, chosen, answer, original, errorWord, corrected }) {
  const box = document.createElement("div");
  box.className = `feedback ${correct ? "ok" : "bad"}`;

  const title = document.createElement("div");
  title.className = "fb-title";
  title.textContent = correct ? "✓ Correct" : timedOut ? "✕ Time's up" : "✕ Not quite";
  box.append(title);

  if (correct) {
    box.append(speedBlock(taken ?? secondsTaken()));
  } else {
    box.append(workedExample({ timedOut, type, stem, chosen, answer, original, errorWord, corrected }));
  }

  const body = document.createElement("p");
  body.className = "fb-why";
  body.textContent = explanation;
  box.append(body);

  if (!correct && lesson?.points?.length) {
    box.append(basicsBlock(lesson));
  }

  card.append(box);
}

function speedBlock(taken) {
  const tier = speedFeedback(taken);
  const wrap = document.createElement("div");
  wrap.className = "fb-speed";

  const head = document.createElement("div");
  head.className = "speed-head";
  const level = document.createElement("span");
  level.className = "speed-badge";
  level.textContent = tier.level;
  const time = document.createElement("span");
  time.className = "speed-time";
  time.textContent = `${taken}s`;
  head.append(level, time);

  const msg = document.createElement("p");
  msg.className = "speed-msg";
  msg.textContent = tier.message;

  wrap.append(head, msg);
  return wrap;
}

function workedExample({ timedOut, type, stem, chosen, answer, original, errorWord, corrected }) {
  const wrap = document.createElement("div");
  wrap.className = "worked";

  if (type === "edit" && corrected) {
    const attempt = chosen && errorWord ? correctSentence(original, errorWord, chosen) : original || stem;
    wrap.append(workedLine("✗", attempt, "bad"));
    wrap.append(workedLine("✓", corrected, "good"));
    return wrap;
  }

  if (/_{2,}/.test(stem || "")) {
    if (!timedOut && chosen) wrap.append(fillBlankLine(stem, chosen, "bad"));
    wrap.append(fillBlankLine(stem, answer, "good"));
    return wrap;
  }

  if (!timedOut && chosen) {
    const yours = document.createElement("div");
    yours.className = "worked-line bad";
    yours.textContent = `✗ You chose: ${chosen}`;
    wrap.append(yours);
  }
  const right = document.createElement("div");
  right.className = "worked-line good";
  right.textContent = `✓ ${answer}`;
  wrap.append(right);
  return wrap;
}

function workedLine(mark, text, kind) {
  const line = document.createElement("div");
  line.className = `worked-line ${kind}`;
  const badge = document.createElement("span");
  badge.className = "worked-mark";
  badge.textContent = mark;
  line.append(badge, document.createTextNode(text));
  return line;
}

function fillBlankLine(stem, word, kind) {
  const line = document.createElement("div");
  line.className = `worked-line ${kind}`;
  const badge = document.createElement("span");
  badge.className = "worked-mark";
  badge.textContent = kind === "good" ? "✓" : "✗";
  line.append(badge);
  const segments = stem.split(/_{2,}/);
  segments.forEach((segment, index) => {
    line.append(document.createTextNode(segment));
    if (index < segments.length - 1) {
      const filled = document.createElement("b");
      filled.textContent = word;
      line.append(filled);
    }
  });
  return line;
}

function basicsBlock(lesson) {
  const block = document.createElement("div");
  block.className = "basics";
  const title = document.createElement("div");
  title.className = "basics-title";
  title.textContent = "The basics";
  const list = document.createElement("ul");
  for (const point of lesson.points) {
    const item = document.createElement("li");
    item.textContent = point;
    list.append(item);
  }
  block.append(title, list);
  return block;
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

export function correctSentence(passage, wrong, right) {
  return passage.replace(new RegExp(escapeRegExp(wrong), "i"), right);
}
