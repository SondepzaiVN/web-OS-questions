import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import discussionQuestions from "../NoSQL/Discussion.json";

const courses = {
  os: {
    title: "Nguyên lý Hệ Điều Hành",
    subtitle: "Cô Khang",
    questionModules: import.meta.glob("../Question/*/*.json", { eager: true }),
    historyKey: "quiz_history",
    draftKey: "quiz_draft",
  },
  nosql: {
    title: "Cơ sở dữ liệu NoSQL",
    questionModules: import.meta.glob("../NoSQL/*/*.json", { eager: true }),
    historyKey: "quiz_history_nosql",
    draftKey: "quiz_draft_nosql",
    refreshDraft: true,
    discussionQuestions,
  },
  mmt: {
    title: "Mạng máy tính",
    subtitle: "CT112",
    historyKey: "quiz_history_mmt",
    draftKey: "quiz_draft_mmt",
    refreshDraft: true,
  },
};

const networkQuestionFiles = import.meta.glob(
  "../ComputerNetworks/CT112/*.json",
);
const NetworksQuiz = lazy(async () => {
  const entries = await Promise.all(
    Object.entries(networkQuestionFiles).map(async ([path, load]) => [path, await load()]),
  );
  const course = { ...courses.mmt, questionModules: Object.fromEntries(entries) };
  return { default: () => <CourseQuiz course={course} /> };
});

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const shuffle = (items) => {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};

const shuffleWithNewOrder = (items, previousOrder, identity) => {
  const ordered = shuffle(items);
  if (
    ordered.length > 1 && ordered.length === previousOrder?.length &&
    ordered.every((item, index) => identity(item) === previousOrder[index])
  ) {
    [ordered[0], ordered[1]] = [ordered[1], ordered[0]];
  }
  return ordered;
};

const questionIdentity = (question) => question.id;
const sourceQuestionId = (topic, question, index) => `${topic.id}-${question.id ?? index}`;
const optionIdentity = (option) => option.originalKey ?? option.key;
const questionAttemptId = (question, index) => question.attemptId ?? index;

const formatTime = (seconds) => {
  const minutes = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${minutes}:${String(secs).padStart(2, "0")}`;
};

const normalizeAnswer = (text) => text.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

const isCorrectAnswer = (question, response) => {
  if (!question.answer || !response) return false;
  if (Array.isArray(question.answer)) {
    return Array.isArray(response) && question.answer.every(
      (value, index) => normalizeAnswer(value) === normalizeAnswer(response[index] ?? ""),
    );
  }
  return response === question.answer || (question.additionalAnswers?.includes(response) ?? false);
};

const formatResponse = (question, response) => {
  if (!response) return "Chưa trả lời";
  if (Array.isArray(response)) {
    return response.map((value, index) => `${question.fields[index]} – ${value}`).join("\n");
  }
  const option = question.options.find(({ key }) => key === response);
  return `${response.toUpperCase()}. ${option?.text ?? ""}`;
};

const formatCorrectAnswers = (question) => Array.isArray(question.answer)
  ? formatResponse(question, question.answer)
  : question.options
    .filter((option) => isCorrectAnswer(question, option.key))
    .map((option) => `${option.key.toUpperCase()}. ${option.text}`)
    .join(" / ");

const summarizeQuiz = (questions, responses) => {
  let correctCount = 0;
  let wrongCount = 0;
  let ungraded = 0;
  let retryCount = 0;
  for (const [index, question] of questions.entries()) {
    const response = responses[questionAttemptId(question, index)];
    if (question.retry) retryCount += 1;
    if (!question.answer) ungraded += 1;
    else if (isCorrectAnswer(question, response)) correctCount += 1;
    else if (response) wrongCount += 1;
  }
  const totalGraded = questions.length - ungraded;
  return {
    correctCount, wrongCount, ungraded, retryCount,
    unanswered: questions.length - Object.keys(responses).length,
    score: totalGraded ? ((correctCount / totalGraded) * 10).toFixed(1) : null,
  };
};

const mapAnswerKeys = (item, options) => {
  return {
    answer:
      options.find((option) => optionIdentity(option) === item.answer)?.key ??
      item.answer,
    additionalAnswers: item.additionalAnswers &&
      options
        .filter((option) => item.additionalAnswers.includes(optionIdentity(option)))
        .map((option) => option.key),
  };
};

const shuffleAnswers = (question, previousOrder) => {
  if (question.choices) {
    return {
      ...question,
      choices: shuffleWithNewOrder(question.choices, previousOrder, (choice) => choice),
    };
  }
  if (!question.options || question.fixedOptions) return question;

  const labels = question.options.map((option) => option.key);
  const ordered = shuffleWithNewOrder(question.options, previousOrder, optionIdentity);
  const labelsByOldKey = Object.fromEntries(ordered.map((option, index) => [option.key, labels[index]]));
  return {
    ...question,
    options: ordered.map((option, index) => ({ ...option, key: labels[index] })),
    answer: labelsByOldKey[question.answer] ?? question.answer,
    additionalAnswers: question.additionalAnswers?.map((key) => labelsByOldKey[key] ?? key),
  };
};

const getAnswerOrder = (question) => question.options?.map(optionIdentity) ?? question.choices;

const needsRetry = (question, response) =>
  Boolean(question.answer && response && !isCorrectAnswer(question, response));

const insertRetry = (questions, question, currentIndex, answers) => {
  const positions = [questions.length];
  for (let index = currentIndex + 1; index < questions.length; index += 1) {
    if (!answers[questionAttemptId(questions[index], index)]) positions.push(index);
  }
  const position = positions[Math.floor(Math.random() * positions.length)];
  const retry = {
    ...shuffleAnswers(question, getAnswerOrder(question)),
    attemptId: questions.length,
    retry: true,
  };
  return [...questions.slice(0, position), retry, ...questions.slice(position)];
};

const buildTopics = (questionModules) => {
  const entries = Object.entries(questionModules);
  return entries
    .map(([path, module]) => {
      const [chapter, filename] = path.split("/").slice(-2);
      if (!chapter || !filename) {
        return null;
      }
      const topic = filename.replace(/\.json$/i, "");
      const questions = module.default ?? module;
      return {
        id: `${chapter}::${topic}`,
        chapter,
        topic,
        questions: Array.isArray(questions) ? questions : [],
      };
    })
    .filter(Boolean);
};

const getPriorityIds = (previousResult, topics) => {
  const toReview = (previousResult?.questions ?? []).filter((question) =>
    !question.retry && (!question.userAnswer || needsRetry(question, question.userAnswer)),
  );
  const ids = new Set(toReview.map(questionIdentity).filter(Boolean));
  const legacyPrompts = new Set(toReview.filter((question) => !question.id).map((question) => question.question));
  if (!legacyPrompts.size) return ids;

  const matches = new Map();
  for (const topic of topics) {
    topic.questions.forEach((question, index) => {
      const prompt = question.question;
      if (legacyPrompts.has(prompt)) {
        matches.set(prompt, matches.has(prompt) ? null : sourceQuestionId(topic, question, index));
      }
    });
  }
  for (const id of matches.values()) {
    if (id) ids.add(id);
  }
  return ids;
};

const buildQuestionSet = (topics, desiredCount, previousOrder, priorityIds) => {
  if (!topics.length || desiredCount <= 0) {
    return [];
  }

  const priority = [];
  const pools = shuffle(topics).map((topic) => {
    const pool = [];
    topic.questions.forEach((item, index) => {
      const id = sourceQuestionId(topic, item, index);
      const question = { ...item, id, chapter: topic.chapter, topic: topic.topic };
      if (priorityIds.has(id)) priority.push(question);
      else pool.push(question);
    });
    return shuffle(pool);
  });
  const prioritized = shuffleWithNewOrder(
    priority,
    previousOrder.questionOrder?.filter((id) => priorityIds.has(id)),
    questionIdentity,
  ).slice(0, desiredCount);
  const picked = [];
  const remaining = Math.min(
    desiredCount - prioritized.length,
    pools.reduce((total, pool) => total + pool.length, 0),
  );
  for (let position = 0; picked.length < remaining; position += 1) {
    for (const pool of pools) {
      if (pool[position]) picked.push(pool[position]);
      if (picked.length === remaining) break;
    }
  }

  const rest = shuffleWithNewOrder(
    picked,
    previousOrder.questionOrder?.filter((id) => !priorityIds.has(id)),
    questionIdentity,
  );
  return [...prioritized, ...rest].map((question, attemptId) => {
    const options = question.options && Object.keys(question.options).sort().map((key) => ({
      key,
      originalKey: key,
      text: question.options[key],
      image: question.optionImages?.[key],
    }));
    return shuffleAnswers({ ...question, options, attemptId }, previousOrder.optionOrders[question.id]);
  });
};

const refreshQuizDraft = (draft, topics) => {
  if (
    !draft ||
    draft.submitted ||
    draft.timeUp ||
    Object.keys(draft.answers ?? {}).length >= draft.quizQuestions.length
  ) {
    return draft;
  }

  const questionsById = new Map(
    topics.flatMap((topic) =>
      topic.questions.map((item, index) => [sourceQuestionId(topic, item, index), item]),
    ),
  );
  const quizQuestions = draft.quizQuestions.map((question) => {
    const current = questionsById.get(question.id);
    if (!current) return question;
    const options = question.options?.map((option) => ({
      ...option,
      text: current.options?.[option.originalKey ?? option.key] ?? option.text,
    }));
    return {
      ...question,
      question: current.question,
      options,
      ...(options ? mapAnswerKeys(current, options) : { answer: current.answer }),
      fields: current.fields,
      reference: current.reference,
      explanation: current.explanation,
    };
  });
  return { ...draft, quizQuestions };
};

const restoreRetryQueue = (draft) => {
  if (!draft || draft.retryEnabled) return draft;

  const answers = draft.answers ?? {};
  const initialSeconds = draft.quizQuestions.length * 60;
  const remainingSeconds = Number(draft.remainingSeconds ?? initialSeconds);
  const elapsedSeconds = Math.max(0, initialSeconds - remainingSeconds);
  if (draft.timeUp || Object.keys(answers).length >= draft.quizQuestions.length) {
    return { ...draft, elapsedSeconds };
  }

  const originalQuestions = draft.quizQuestions.map((question, attemptId) => ({
    ...question,
    attemptId,
  }));
  const currentIndex = clamp(Number(draft.currentIndex) || 0, 0, originalQuestions.length - 1);
  const quizQuestions = originalQuestions.reduce((queue, question) => {
    if (!needsRetry(question, answers[question.attemptId])) return queue;
    return insertRetry(queue, question, currentIndex, answers);
  }, originalQuestions);
  return { ...draft, quizQuestions, elapsedSeconds };
};

const loadHistory = (key) => {
  try {
    const data = localStorage.getItem(key);
    return data ? JSON.parse(data) : [];
  } catch {
    return [];
  }
};

const saveHistory = (key, history) => {
  try {
    localStorage.setItem(key, JSON.stringify(history));
  } catch {
    console.warn("Không thể lưu lịch sử vào localStorage");
  }
};

const loadQuizDraft = (key) => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed?.quizQuestions) || !parsed.quizQuestions.length) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

const saveQuizDraft = (key, draft) => {
  try {
    localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    console.warn("Không thể lưu tiến độ làm bài");
  }
};

const clearQuizDraft = (key) => {
  try {
    localStorage.removeItem(key);
  } catch {
    console.warn("Không thể xóa tiến độ làm bài");
  }
};

const loadQuizOrder = (key) => {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved && typeof saved === "object") {
      return { questionOrder: saved.questionOrder, optionOrders: saved.optionOrders ?? saved };
    }
  } catch {
    console.warn("Không thể đọc thứ tự bài trước");
  }
  return { optionOrders: {} };
};

const saveQuizOrder = (key, order) => {
  try {
    localStorage.setItem(key, JSON.stringify(order));
  } catch {
    console.warn("Không thể lưu thứ tự bài trước");
  }
};

const formatDate = (timestamp) => {
  const date = new Date(timestamp);
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const renderQuestionContent = (text, images, table) => {
  if (!text) {
    return null;
  }
  const [body, note] = String(text).split(/\n---\n/);
  const [main, ...rest] = body.split(/\n\s*\n/);
  const block = rest.join("\n\n");
  return (
    <>
      <p className="question-main">{main}</p>
      {block && (
        <pre className="question-block">
          <code>{block}</code>
        </pre>
      )}
      {note && <p className="question-note">{note}</p>}
      {table && (
        <div className="question-table">
          <table>
            <thead><tr>{table[0].map((cell, index) => <th key={index}>{cell}</th>)}</tr></thead>
            <tbody>{table.slice(1).map((row, index) => (
              <tr key={index}>{row.map((cell, column) => <td key={column}>{cell}</td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {images?.length > 0 && (
        <div className="question-images">
          {images.map((image, index) => (
            <img
              key={image}
              src={`${import.meta.env.BASE_URL}${image}`}
              alt={
                images.length === 1
                  ? "Hình minh họa câu hỏi"
                  : `Hình minh họa ${index + 1}`
              }
              loading="lazy"
            />
          ))}
        </div>
      )}
    </>
  );
};

function AnswerFields({ question, response, disabled, onSubmit }) {
  const [values, setValues] = useState(() => question.fields.map(() => ""));
  const currentValues = response ?? values;
  const update = (index, value) => setValues((previous) =>
    previous.map((entry, position) => position === index ? value : entry),
  );
  const matching = question.type === "matching" && question.choices?.length > 0;
  if (question.type === "matching" && !matching) {
    return (
      <div className="answer-fields">
        <p className="question-note">{question.reference}</p>
        {!disabled && (
          <button type="button" className="ghost" onClick={() => onSubmit(["Đã xem"], Date.now())}>
            Đã xem
          </button>
        )}
      </div>
    );
  }
  const renderField = (index) => matching ? (
    <select
      value={currentValues[index]}
      onChange={(event) => update(index, event.target.value)}
      disabled={disabled}
      required
    >
      <option value="">Chọn mô tả</option>
      {question.choices.map((choice) => <option key={choice}>{choice}</option>)}
    </select>
  ) : (
    <input
      type="text"
      value={currentValues[index]}
      onChange={(event) => update(index, event.target.value)}
      disabled={disabled}
      required
    />
  );
  return (
    <form className="answer-fields" onSubmit={(event) => {
      event.preventDefault();
      if (!disabled && currentValues.every((value) => value.trim())) {
        onSubmit(currentValues.map((value) => value.trim()), Date.now());
      }
    }}>
      {question.type === "matching" ? (
        <div className="question-table">
          <table>
            <thead><tr><th scope="col">Mục cần nối</th><th scope="col">Mô tả</th></tr></thead>
            <tbody>{question.fields.map((field, index) => (
              <tr key={field}>
                <th scope="row">{field}</th>
                <td><label className="match-field"><span>{field}</span>{renderField(index)}</label></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : question.fields.map((field, index) => (
        <label key={field}>{field}{renderField(index)}</label>
      ))}
      {!disabled && <button type="submit" className="primary">Kiểm tra đáp án</button>}
      {response && question.answer && (
        <p role="status">{isCorrectAnswer(question, response) ? "✓ Chính xác!" : "Đáp án cần đối chiếu lại."}</p>
      )}
    </form>
  );
}

function ReviewQuestion({ question, index, response, filter }) {
  const correct = isCorrectAnswer(question, response);
  if (filter === "correct" && !correct) return null;
  if (filter === "wrong" && (correct || !question.answer)) return null;
  const status = question.answer ? (correct ? "correct" : "wrong") : "ungraded";
  return (
    <div className={`review-item review-${status}`}>
      <p className="review-index">Câu {index + 1}{question.retry && " · Làm lại"}</p>
      <div className="review-question">
        {renderQuestionContent(question.question, question.images, question.table)}
      </div>
      <p className={`review-answer ${status}`}>Bạn trả lời {formatResponse(question, response)}</p>
      {question.answer ? (
        <p className="review-answer correct-answer">
          {correct ? "✓ Chính xác!" : `${question.suggestedAnswer ? "Đáp án gợi ý" : "Đáp án đúng"} ${formatCorrectAnswers(question)}`}
        </p>
      ) : <p className="review-answer">Tự đối chiếu{question.reference ? ` – ${question.reference}` : ""}</p>}
    </div>
  );
}

const getCourseId = () => {
  const id = window.location.hash.slice(1);
  return Object.hasOwn(courses, id) ? id : "os";
};

function App() {
  const [courseId, setCourseId] = useState(getCourseId);
  const course = courses[courseId];

  useEffect(() => {
    const handleHashChange = () => setCourseId(getCourseId());
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  useEffect(() => {
    document.title = `Trắc nghiệm ${course.title}`;
  }, [course.title]);

  return (
    <div className="app">
      <header className="hero">
        <div className="hero-title">
          <h1>
            Trắc nghiệm <br />
            {course.title}
            {course.subtitle && (
              <span className="title-sub">{course.subtitle}</span>
            )}
          </h1>
        </div>
        <div className="hero-meta">
          <p className="author">Phát triển bởi Đặng Lam Sơn</p>
        </div>
      </header>
      <nav className="course-nav" aria-label="Môn học">
        {Object.entries(courses).map(([id, item]) => (
          <a
            key={id}
            href={`#${id}`}
            aria-current={id === courseId ? "page" : undefined}
          >
            {item.title}
          </a>
        ))}
      </nav>
      {courseId === "mmt" ? (
        <Suspense fallback={<p role="status">Đang tải câu hỏi…</p>}>
          <NetworksQuiz />
        </Suspense>
      ) : (
        <CourseQuiz key={courseId} course={course} />
      )}
    </div>
  );
}

function CourseQuiz({ course }) {
  const optionOrderKey = `${course.draftKey}_previous_option_orders`;
  const previousOrderRef = useRef(null);
  const topics = useMemo(() => buildTopics(course.questionModules), [course]);
  const [draft] = useState(() => {
    const saved = loadQuizDraft(course.draftKey);
    return restoreRetryQueue(course.refreshDraft ? refreshQuizDraft(saved, topics) : saved);
  });
  const [selectedTopics, setSelectedTopics] = useState(() =>
    draft && Array.isArray(draft.selectedTopics) && draft.selectedTopics.length
      ? draft.selectedTopics
      : topics.map((topic) => topic.id),
  );
  const [questionCount, setQuestionCount] = useState(() =>
    draft
      ? clamp(
          Number(draft.questionCount) || draft.quizQuestions.length,
          1,
          draft.quizQuestions.length,
        )
      : 30,
  );
  const [phase, setPhase] = useState(draft ? "quiz" : "setup");
  const [{ quizQuestions, answers }, setQuiz] = useState(() => ({
    quizQuestions: draft?.quizQuestions ?? [],
    answers: draft?.answers ?? {},
  }));
  const [elapsedSeconds, setElapsedSeconds] = useState(Number(draft?.elapsedSeconds) || 0);
  const [timeUp, setTimeUp] = useState(Boolean(draft?.timeUp));
  const [submitted, setSubmitted] = useState(Boolean(draft?.submitted));
  const [showReview, setShowReview] = useState(Boolean(draft?.showReview));
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(() =>
    draft
      ? clamp(Number(draft.currentIndex) || 0, 0, draft.quizQuestions.length - 1)
      : 0,
  );
  const [reviewFilter, setReviewFilter] = useState(() =>
    ["correct", "wrong"].includes(draft?.reviewFilter)
      ? draft.reviewFilter
      : "all",
  );
  const [history, setHistory] = useState(() => loadHistory(course.historyKey));
  const [selectedHistoryItem, setSelectedHistoryItem] = useState(null);
  const hasSavedRef = useRef(false);

  const groupedTopics = useMemo(() => {
    return topics.reduce((acc, topic) => {
      if (!acc[topic.chapter]) {
        acc[topic.chapter] = [];
      }
      acc[topic.chapter].push(topic);
      return acc;
    }, {});
  }, [topics]);

  const selectedTopicItems = useMemo(() => {
    return topics.filter((topic) => selectedTopics.includes(topic.id));
  }, [topics, selectedTopics]);

  const maxAvailable = selectedTopicItems.reduce(
    (total, topic) => total + topic.questions.length,
    0,
  );

  const answeredCount = Object.keys(answers).length;
  const allAnswered =
    quizQuestions.length > 0 && answeredCount === quizQuestions.length;
  const allSelected = selectedTopics.length === topics.length;
  const lastIndex = Math.max(quizQuestions.length - 1, 0);
  const currentQuestion = quizQuestions[currentIndex];
  const currentResponse = currentQuestion && answers[questionAttemptId(currentQuestion, currentIndex)];
  const isReview = timeUp || submitted || allAnswered;
  const unansweredIndex = currentIndex === lastIndex && !isReview
    ? quizQuestions.findIndex((question, index) => !answers[questionAttemptId(question, index)])
    : -1;
  const canJumpToUnanswered = unansweredIndex >= 0 && unansweredIndex !== currentIndex;
  const statusLabel = timeUp
    ? "Hết giờ"
    : submitted
      ? "Đã nộp bài"
      : allAnswered
        ? "Hoàn thành"
        : "Đang ôn tập";
  const getMaxAvailable = (topicIds) =>
    topics
      .filter((topic) => topicIds.includes(topic.id))
      .reduce((total, topic) => total + topic.questions.length, 0);

  const handleSaveResult = (questions, responses, timestamp) => {
    if (hasSavedRef.current || !questions.length) return;
    const historyItem = {
      id: timestamp,
      timestamp,
      totalQuestions: questions.length,
      ...summarizeQuiz(questions, responses),
      questions: questions.map((q, index) => ({
        id: q.id,
        question: q.question,
        images: q.images,
        table: q.table,
        fields: q.fields,
        options: q.options,
        answer: q.answer,
        additionalAnswers: q.additionalAnswers,
        suggestedAnswer: q.suggestedAnswer,
        reference: q.reference,
        retry: q.retry,
        userAnswer: responses[questionAttemptId(q, index)] ?? null,
      })),
    };

    const newHistory = [historyItem, ...history].slice(0, 20);
    setHistory(newHistory);
    saveHistory(course.historyKey, newHistory);
    hasSavedRef.current = true;
  };

  useEffect(() => {
    if (phase !== "quiz" || !quizQuestions.length) {
      return;
    }

    saveQuizDraft(course.draftKey, {
      phase,
      selectedTopics,
      questionCount,
      quizQuestions,
      answers,
      retryEnabled: true,
      elapsedSeconds,
      timeUp,
      submitted,
      showReview,
      currentIndex,
      reviewFilter,
    });
  }, [
    course.draftKey,
    phase,
    selectedTopics,
    questionCount,
    quizQuestions,
    answers,
    elapsedSeconds,
    timeUp,
    submitted,
    showReview,
    currentIndex,
    reviewFilter,
  ]);

  useEffect(() => {
    if (phase !== "quiz" || isReview) return undefined;
    const timer = setInterval(() => {
      setElapsedSeconds((previous) => previous + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [phase, isReview]);

  const handleToggleTopic = (topicId) => {
    setSelectedTopics((prev) => {
      const next = prev.includes(topicId)
        ? prev.filter((id) => id !== topicId)
        : [...prev, topicId];
      const nextMax = getMaxAvailable(next);
      setQuestionCount((current) =>
        clamp(current || 1, 1, Math.max(nextMax, 1)),
      );
      return next;
    });
  };

  const handleToggleAll = () => {
    if (allSelected) {
      setSelectedTopics([]);
      setQuestionCount((current) => clamp(current || 1, 1, 1));
      return;
    }
    const next = topics.map((topic) => topic.id);
    setSelectedTopics(next);
    const nextMax = getMaxAvailable(next);
    setQuestionCount((current) => clamp(current || 1, 1, Math.max(nextMax, 1)));
  };

  const handleStart = () => {
    if (maxAvailable === 0) {
      return;
    }
    hasSavedRef.current = false;
    const desired = clamp(Math.trunc(questionCount) || 1, 1, maxAvailable);
    const questions = buildQuestionSet(
      selectedTopicItems,
      desired,
      previousOrderRef.current ?? loadQuizOrder(optionOrderKey),
      getPriorityIds(history[0], topics),
    );
    setQuiz({ quizQuestions: questions, answers: {} });
    setElapsedSeconds(0);
    setTimeUp(false);
    setSubmitted(false);
    setShowReview(false);
    setCurrentIndex(0);
    setPhase("quiz");
  };

  const handleSelect = (response, timestamp) => {
    if (isReview || phase !== "quiz" || !currentQuestion || currentResponse) {
      return;
    }
    const attemptId = questionAttemptId(currentQuestion, currentIndex);
    const nextAnswers = {
      ...answers,
      [attemptId]: response,
    };
    const nextQuestions = needsRetry(currentQuestion, response)
      ? insertRetry(quizQuestions, currentQuestion, currentIndex, nextAnswers)
      : quizQuestions;
    setQuiz({ quizQuestions: nextQuestions, answers: nextAnswers });
    if (Object.keys(nextAnswers).length === nextQuestions.length) {
      handleSaveResult(nextQuestions, nextAnswers, timestamp);
    }
  };

  const handleSubmit = (event) => {
    if (isReview || !quizQuestions.length) return;
    const timestamp = Math.round(performance.timeOrigin + event.timeStamp);
    handleSaveResult(quizQuestions, answers, timestamp);
    setSubmitted(true);
    setShowReview(true);
  };

  const handleReset = () => {
    if (quizQuestions.length) {
      const originalQuestions = quizQuestions.filter((question) => !question.retry);
      const previousOrder = {
        questionOrder: originalQuestions.map(questionIdentity),
        optionOrders: Object.fromEntries(
          originalQuestions.map((question) => [question.id, getAnswerOrder(question)]),
        ),
      };
      previousOrderRef.current = previousOrder;
      saveQuizOrder(optionOrderKey, previousOrder);
    }
    setPhase("setup");
    setQuiz({ quizQuestions: [], answers: {} });
    setElapsedSeconds(0);
    setTimeUp(false);
    setSubmitted(false);
    setShowReview(false);
    setCurrentIndex(0);
    setReviewFilter("all");
    setSelectedHistoryItem(null);
    hasSavedRef.current = false;
    clearQuizDraft(course.draftKey);
  };

  const handleViewHistoryDetail = (item) => {
    setSelectedHistoryItem(item);
    setPhase("history-detail");
    setReviewFilter("all");
  };

  const handleDeleteHistory = (itemId) => {
    const newHistory = history.filter((item) => item.id !== itemId);
    setHistory(newHistory);
    saveHistory(course.historyKey, newHistory);
  };

  const handleClearAllHistory = () => {
    setHistory([]);
    saveHistory(course.historyKey, []);
  };

  const handleNext = () => {
    setCurrentIndex(canJumpToUnanswered ? unansweredIndex : Math.min(currentIndex + 1, lastIndex));
  };

  const handlePrev = () => {
    setCurrentIndex((prev) => Math.max(prev - 1, 0));
  };

  return (
    <>
      {phase === "setup" ? (
        <>
          <section className="panel setup">
            <div className="field">
              <label htmlFor="question-count">Số câu ban đầu</label>
              <div className="input-row">
                <input
                  id="question-count"
                  type="number"
                  min={maxAvailable ? "1" : "0"}
                  max={maxAvailable}
                  value={questionCount}
                  onChange={(event) => {
                    const raw = Math.trunc(Number(event.target.value));
                    const next = clamp(raw || 1, 1, Math.max(maxAvailable, 1));
                    setQuestionCount(next);
                  }}
                />
                <span className="hint">Tối đa {maxAvailable || 0} câu</span>
              </div>
              <span className="hint">Câu trả lời sai sẽ xuất hiện lại cho đến khi bạn trả lời đúng.</span>
              {history.length > 0 && (
                <span className="hint">Đề mới ưu tiên câu chưa làm hoặc sai ở lần trả lời đầu tiên của bài gần nhất.</span>
              )}
            </div>

            <div className="field">
              <label>Chọn phần kiến thức</label>
              <button
                className="dropdown-trigger"
                type="button"
                aria-expanded={isDropdownOpen}
                onClick={() => setIsDropdownOpen((prev) => !prev)}
              >
                <span>
                  {allSelected
                    ? "Tất cả chủ đề"
                    : `Đã chọn ${selectedTopics.length} / ${topics.length}`}
                </span>
                <span className="chevron">{isDropdownOpen ? "▲" : "▼"}</span>
              </button>
              {isDropdownOpen && (
                <div className="dropdown">
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={handleToggleAll}
                    />
                    <span>Tất cả</span>
                  </label>
                  {Object.entries(groupedTopics).map(
                    ([chapter, chapterTopics]) => (
                      <div key={chapter} className="dropdown-group">
                        <p className="group-title">{chapter}</p>
                        {chapterTopics.map((topic) => (
                          <label key={topic.id} className="checkbox-row">
                            <input
                              type="checkbox"
                              checked={selectedTopics.includes(topic.id)}
                              onChange={() => handleToggleTopic(topic.id)}
                            />
                            <span>{topic.topic}</span>
                          </label>
                        ))}
                      </div>
                    ),
                  )}
                </div>
              )}
            </div>

            <button
              className="primary"
              type="button"
              onClick={handleStart}
              disabled={!maxAvailable}
            >
              Bắt đầu làm bài
            </button>
          </section>

          {course.discussionQuestions && (
            <details className="panel discussion">
              <summary>Bài 2 · Câu hỏi tự luận ({course.discussionQuestions.length})</summary>
              <ol>
                {course.discussionQuestions.map((question) => (
                  <li key={question}>{question}</li>
                ))}
              </ol>
            </details>
          )}

          {history.length > 0 && (
            <section className="history-home">
              <div className="history-home-header">
                <h3>📋 Lịch sử làm bài</h3>
                <button
                  className="clear-history-btn"
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm("Bạn có chắc muốn xóa toàn bộ lịch sử?")
                    ) {
                      handleClearAllHistory();
                    }
                  }}
                >
                  Xóa tất cả
                </button>
              </div>
              <div className="history-cards">
                {history.map((item) => (
                  <div
                    key={item.id}
                    className={`history-card ${item.score == null ? "" : parseFloat(item.score) >= 5 ? "pass" : "fail"}`}
                    onClick={() => handleViewHistoryDetail(item)}
                  >
                    <div className="card-score">{item.score ?? "—"}</div>
                    <div className="card-info">
                      <p className="card-date">{formatDate(item.timestamp)}</p>
                      <p className="card-stats">
                        <span className="correct">✓{item.correctCount}</span>
                        <span className="wrong">✗{item.wrongCount}</span>
                        <span className="total">/{item.totalQuestions}</span>
                      </p>
                    </div>
                    <button
                      className="card-delete"
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteHistory(item.id);
                      }}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      ) : phase === "history-detail" && selectedHistoryItem ? (
        <section className="panel review history-detail">
          <div className="history-header">
            <h2>
              Chi tiết bài làm - {formatDate(selectedHistoryItem.timestamp)}
            </h2>
            <button className="ghost" type="button" onClick={handleReset}>
              ← Quay lại trang chủ
            </button>
          </div>

          <div className="review-summary">
            <div className="summary-item correct">
              <span className="summary-label">Lượt trả lời đúng</span>
              <span className="summary-value">
                {selectedHistoryItem.correctCount}
              </span>
            </div>
            <div className="summary-item wrong">
              <span className="summary-label">Lượt trả lời sai</span>
              <span className="summary-value">
                {selectedHistoryItem.wrongCount}
              </span>
            </div>
            <div className="summary-item">
              <span className="summary-label">Chưa trả lời</span>
              <span className="summary-value">
                {selectedHistoryItem.unanswered}
              </span>
            </div>
            <div className="summary-item score">
              <span className="summary-label">Điểm số</span>
              <span className="summary-value">
                {selectedHistoryItem.score == null ? "—" : `${selectedHistoryItem.score}/10`}
              </span>
            </div>
            {selectedHistoryItem.ungraded > 0 && (
              <div className="summary-item">
                <span className="summary-label">Tự đối chiếu</span>
                <span className="summary-value">{selectedHistoryItem.ungraded}</span>
              </div>
            )}
            {selectedHistoryItem.retryCount > 0 && (
              <div className="summary-item">
                <span className="summary-label">Lượt làm lại</span>
                <span className="summary-value">{selectedHistoryItem.retryCount}</span>
              </div>
            )}
          </div>

          <div className="review-filters">
            <button
              type="button"
              className={`filter-btn ${reviewFilter === "all" ? "active" : ""}`}
              onClick={() => setReviewFilter("all")}
            >
              Tất cả
            </button>
            <button
              type="button"
              className={`filter-btn filter-correct ${reviewFilter === "correct" ? "active" : ""}`}
              onClick={() => setReviewFilter("correct")}
            >
              Câu đúng
            </button>
            <button
              type="button"
              className={`filter-btn filter-wrong ${reviewFilter === "wrong" ? "active" : ""}`}
              onClick={() => setReviewFilter("wrong")}
            >
              Câu sai
            </button>
          </div>

          <div className="review-grid">
            {selectedHistoryItem.questions.map((item, index) => (
              <ReviewQuestion
                key={index}
                question={item}
                index={index}
                response={item.userAnswer}
                filter={reviewFilter}
              />
            ))}
          </div>
        </section>
      ) : (
        <section className="quiz">
          <div className="panel quiz-header">
            <div>
              <p className="meta-label">Thời gian làm bài</p>
              <p className="timer">
                {formatTime(elapsedSeconds)}
              </p>
            </div>
            <div>
              <p className="meta-label">Tiến độ</p>
              <p className="meta-value">
                {answeredCount} / {quizQuestions.length} lượt
              </p>
              <p className="meta-sub">
                Câu {currentIndex + 1} / {quizQuestions.length}
              </p>
            </div>
            <div>
              <p className="meta-label">Chế độ</p>
              <p className="meta-value">{statusLabel}</p>
            </div>
            <div className="quiz-header-actions">
              {!isReview && (
                <button className="primary" type="button" onClick={handleSubmit}>
                  Nộp bài
                </button>
              )}
              <button className="ghost" type="button" onClick={handleReset}>
                Tạo bài mới
              </button>
            </div>
          </div>

          {timeUp && (
            <div className="notice danger">
              Hết thời gian làm bài. Hãy xem lại các câu đã trả lời.
            </div>
          )}
          {allAnswered && !timeUp && (
            <div className="notice success">
              Bạn đã hoàn thành bài ôn tập.
            </div>
          )}
          {submitted && (
            <div className="notice success" role="status">
              Đã nộp bài. Bạn có thể xem điểm và đáp án trong phần tổng kết.
            </div>
          )}

          {currentQuestion && (
            <div className="question-single">
              <article className="question-card" key={questionAttemptId(currentQuestion, currentIndex)}>
                <div className="question-meta">
                  <span className="index">Câu {currentIndex + 1}{currentQuestion.retry && " · Làm lại"}</span>
                  <span className="topic">
                    {currentQuestion.chapter} / {currentQuestion.topic}
                  </span>
                </div>
                <div className="question-text">
                  {renderQuestionContent(
                    currentQuestion.question,
                    currentQuestion.images,
                    currentQuestion.table,
                  )}
                </div>
                {currentQuestion.fields ? (
                  <AnswerFields
                    question={currentQuestion}
                    response={currentResponse}
                    disabled={isReview || Boolean(currentResponse)}
                    onSubmit={handleSelect}
                  />
                ) : <div className="options">
                  {currentQuestion.options.map((option) => {
                    const selectedAnswer = currentResponse;
                    const isChosen = selectedAnswer === option.key;
                    const optionIsCorrect = isCorrectAnswer(currentQuestion, option.key);
                    const isCorrect = (selectedAnswer || isReview) && optionIsCorrect;
                    const isWrong = isChosen && currentQuestion.answer && !optionIsCorrect;
                    return (
                      <button
                        key={option.key}
                        type="button"
                        className={`option ${isChosen ? "picked" : ""} ${
                          isCorrect ? "correct" : ""
                        } ${isWrong ? "wrong" : ""}`}
                        onClick={() => handleSelect(option.key, Date.now())}
                        disabled={isReview || Boolean(selectedAnswer)}
                      >
                        <span className="opt-key">
                          {option.key.toUpperCase()}
                        </span>
                        <span className="opt-text">
                          {option.image ? (
                            <img
                              className="option-diagram"
                              src={`${import.meta.env.BASE_URL}${option.image}`}
                              alt={option.text}
                            />
                          ) : (
                            option.text
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>}
                {!isReview && needsRetry(currentQuestion, currentResponse) && (
                  <p className="question-note" role="status">Câu này sẽ xuất hiện lại ở một vị trí ngẫu nhiên trong phần còn lại.</p>
                )}
                {(currentResponse || isReview) && !currentQuestion.answer && (
                  <p className="question-note">Tự đối chiếu{currentQuestion.reference && !(currentQuestion.type === "matching" && !currentQuestion.choices) ? ` – ${currentQuestion.reference}` : ""}. Câu này không tính điểm.</p>
                )}
                {(currentResponse || isReview) && currentQuestion.fields && currentQuestion.answer && (
                  <p className="correct-answer answer-key">Đáp án {formatCorrectAnswers(currentQuestion)}</p>
                )}
                {(currentResponse || (isReview && currentQuestion.suggestedAnswer)) &&
                  (currentQuestion.explanation || currentQuestion.suggestedAnswer) && (
                    <details className="explain" open>
                      <summary>
                        {currentQuestion.suggestedAnswer ? "Đáp án gợi ý" : "Giải thích"}
                      </summary>
                      {currentQuestion.suggestedAnswer && (
                        <strong>{currentQuestion.answer.toUpperCase()}</strong>
                      )}
                      {currentQuestion.explanation && <p>{currentQuestion.explanation}</p>}
                    </details>
                  )}
              </article>

              <div className="question-nav">
                <button
                  className="ghost"
                  type="button"
                  onClick={handlePrev}
                  disabled={currentIndex === 0}
                >
                  Quay lại
                </button>
                <button
                  className="ghost"
                  type="button"
                  onClick={handleNext}
                  disabled={currentIndex === lastIndex && !canJumpToUnanswered}
                >
                  {canJumpToUnanswered ? "Tới câu chưa trả lời" : "Câu tiếp theo"}
                </button>
              </div>
            </div>
          )}

          {isReview && (
            <div className="quiz-actions">
              <button
                className="primary"
                type="button"
                onClick={() => setShowReview((prev) => !prev)}
              >
                {showReview ? "Ẩn tổng kết" : "Xem tổng kết"}
              </button>
            </div>
          )}

          {showReview && (
            <section className="panel review">
              <h2>Tổng kết bài làm</h2>
              {(() => {
                const { correctCount, wrongCount, unanswered, ungraded, retryCount, score } =
                  summarizeQuiz(quizQuestions, answers);
                return (
                  <div className="review-summary">
                    <div className="summary-item correct">
                      <span className="summary-label">Lượt trả lời đúng</span>
                      <span className="summary-value">{correctCount}</span>
                    </div>
                    <div className="summary-item wrong">
                      <span className="summary-label">Lượt trả lời sai</span>
                      <span className="summary-value">{wrongCount}</span>
                    </div>
                    <div className="summary-item">
                      <span className="summary-label">Chưa trả lời</span>
                      <span className="summary-value">
                        {unanswered}
                      </span>
                    </div>
                    <div className="summary-item score">
                      <span className="summary-label">Điểm số</span>
                      <span className="summary-value">{score == null ? "—" : `${score}/10`}</span>
                    </div>
                    {ungraded > 0 && (
                      <div className="summary-item">
                        <span className="summary-label">Tự đối chiếu</span>
                        <span className="summary-value">{ungraded}</span>
                      </div>
                    )}
                    {retryCount > 0 && (
                      <div className="summary-item">
                        <span className="summary-label">Lượt làm lại</span>
                        <span className="summary-value">{retryCount}</span>
                      </div>
                    )}
                  </div>
                );
              })()}
              <div className="review-filters">
                <button
                  type="button"
                  className={`filter-btn ${reviewFilter === "all" ? "active" : ""}`}
                  onClick={() => setReviewFilter("all")}
                >
                  Tất cả
                </button>
                <button
                  type="button"
                  className={`filter-btn filter-correct ${reviewFilter === "correct" ? "active" : ""}`}
                  onClick={() => setReviewFilter("correct")}
                >
                  Câu đúng
                </button>
                <button
                  type="button"
                  className={`filter-btn filter-wrong ${reviewFilter === "wrong" ? "active" : ""}`}
                  onClick={() => setReviewFilter("wrong")}
                >
                  Câu sai
                </button>
              </div>
              <div className="review-grid">
                {quizQuestions.map((item, index) => (
                  <ReviewQuestion
                    key={questionAttemptId(item, index)}
                    question={item}
                    index={index}
                    response={answers[questionAttemptId(item, index)]}
                    filter={reviewFilter}
                  />
                ))}
              </div>
            </section>
          )}
        </section>
      )}
    </>
  );
}

export default App;
