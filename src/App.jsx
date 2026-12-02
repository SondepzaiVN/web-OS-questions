import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import discussionQuestions from "../NoSQL/Discussion.json";

const courses = {
  os: {
    title: "Nguyên lý Hệ Điều Hành",
    subtitle: "Cô Khang",
    questionModules: import.meta.glob("../Question/*/*.json", { eager: true }),
    historyKey: "quiz_history",
    draftKey: "quiz_draft",
    shuffleOptions: true,
  },
  nosql: {
    title: "Cơ sở dữ liệu NoSQL",
    questionModules: import.meta.glob("../NoSQL/*/*.json", { eager: true }),
    historyKey: "quiz_history_nosql",
    draftKey: "quiz_draft_nosql",
    discussionQuestions,
  },
};

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const shuffle = (items) => {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};

const formatTime = (seconds) => {
  const minutes = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${minutes}:${String(secs).padStart(2, "0")}`;
};

const isCorrectAnswer = (question, key) =>
  key === question.answer || (question.additionalAnswers?.includes(key) ?? false);

const formatCorrectAnswers = (question) =>
  question.options
    .filter((option) => isCorrectAnswer(question, option.key))
    .map((option) => `${option.key.toUpperCase()}. ${option.text}`)
    .join(" / ");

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

const buildQuestionSet = (topics, desiredCount, shuffleOptions) => {
  if (!topics.length || desiredCount <= 0) {
    return [];
  }

  const counts = topics.map(() => 0);
  let remaining = desiredCount;
  let madeProgress = true;

  while (remaining > 0 && madeProgress) {
    madeProgress = false;
    for (let i = 0; i < topics.length && remaining > 0; i += 1) {
      if (counts[i] < topics[i].questions.length) {
        counts[i] += 1;
        remaining -= 1;
        madeProgress = true;
      }
    }
  }

  const picked = topics.flatMap((topic, index) => {
    const list = shuffle(topic.questions).slice(0, counts[index]);
    return list.map((item, itemIndex) => {
      const labelOrder = Object.keys(item.options).sort();
      const originalOptions = labelOrder.map((key) => ({
        originalKey: key,
        text: item.options[key],
        image: item.optionImages?.[key],
      }));
      const orderedOptions = shuffleOptions
        ? shuffle(originalOptions)
        : originalOptions;
      const options = orderedOptions.map((option, index) => ({
        ...option,
        key: labelOrder[index],
      }));
      const mappedAnswer =
        options.find((option) => option.originalKey === item.answer)?.key ??
        item.answer;
      return {
        id: `${topic.id}-${item.id ?? itemIndex}`,
        question: item.question,
        options,
        answer: mappedAnswer,
        additionalAnswers: item.additionalAnswers &&
          options
            .filter((option) => item.additionalAnswers.includes(option.originalKey))
            .map((option) => option.key),
        explanation: item.explanation,
        suggestedAnswer: item.suggestedAnswer,
        chapter: topic.chapter,
        topic: topic.topic,
      };
    });
  });

  return shuffle(picked);
};

const refreshNoSqlDraft = (draft, topics) => {
  if (
    !draft ||
    draft.timeUp ||
    Object.keys(draft.answers ?? {}).length >= draft.quizQuestions.length
  ) {
    return draft;
  }

  const questionsById = new Map(
    topics.flatMap((topic) =>
      topic.questions.map((item) => [`${topic.id}-${item.id}`, item]),
    ),
  );
  const quizQuestions = draft.quizQuestions.map((question) => {
    const current = questionsById.get(question.id);
    if (!current) return question;
    return {
      ...question,
      question: current.question,
      answer: current.answer,
      additionalAnswers: current.additionalAnswers,
      explanation: current.explanation,
    };
  });
  return { ...draft, quizQuestions };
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

const renderQuestionContent = (text) => {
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
    </>
  );
};

const getCourseId = () => (window.location.hash === "#nosql" ? "nosql" : "os");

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
      <CourseQuiz key={courseId} course={course} />
    </div>
  );
}

function CourseQuiz({ course }) {
  const topics = useMemo(() => buildTopics(course.questionModules), [course]);
  const [draft] = useState(() => {
    const saved = loadQuizDraft(course.draftKey);
    return course === courses.nosql ? refreshNoSqlDraft(saved, topics) : saved;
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
  const [quizQuestions, setQuizQuestions] = useState(draft?.quizQuestions ?? []);
  const [answers, setAnswers] = useState(
    draft?.answers && typeof draft.answers === "object" ? draft.answers : {},
  );
  const [remainingSeconds, setRemainingSeconds] = useState(() =>
    Math.max(Number(draft?.remainingSeconds) || 0, 0),
  );
  const [timeUp, setTimeUp] = useState(Boolean(draft?.timeUp));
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
  const answersRef = useRef(answers);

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
  const isReview = timeUp || allAnswered;
  const statusLabel = timeUp
    ? "Hết giờ"
    : allAnswered
      ? "Hoàn thành"
      : "Đang thi";
  const getMaxAvailable = (topicIds) =>
    topics
      .filter((topic) => topicIds.includes(topic.id))
      .reduce((total, topic) => total + topic.questions.length, 0);

  const handleSaveResult = useCallback(
    (answersSnapshot) => {
      if (hasSavedRef.current) return;
      if (quizQuestions.length === 0) return;
      const currentAnswers = answersSnapshot ?? answers;
      const correctCount = quizQuestions.filter(
        (item, index) => isCorrectAnswer(item, currentAnswers[index]),
      ).length;
      const score = ((correctCount / quizQuestions.length) * 10).toFixed(1);

      const historyItem = {
        id: Date.now(),
        timestamp: Date.now(),
        totalQuestions: quizQuestions.length,
        correctCount,
        wrongCount: Object.keys(currentAnswers).length - correctCount,
        unanswered: quizQuestions.length - Object.keys(currentAnswers).length,
        score,
        questions: quizQuestions.map((q, index) => ({
          question: q.question,
          options: q.options,
          answer: q.answer,
          additionalAnswers: q.additionalAnswers,
          suggestedAnswer: q.suggestedAnswer,
          userAnswer: currentAnswers[index] || null,
          isCorrect: isCorrectAnswer(q, currentAnswers[index]),
        })),
      };

      setHistory((prev) => {
        const newHistory = [historyItem, ...prev].slice(0, 20); // Keep max 20 records
        saveHistory(course.historyKey, newHistory);
        return newHistory;
      });
      hasSavedRef.current = true;
    },
    [answers, course.historyKey, quizQuestions],
  );

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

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
      remainingSeconds,
      timeUp,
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
    remainingSeconds,
    timeUp,
    showReview,
    currentIndex,
    reviewFilter,
  ]);

  useEffect(() => {
    if (phase !== "quiz") {
      return undefined;
    }
    if (allAnswered) {
      return undefined;
    }
    if (remainingSeconds <= 0) {
      return undefined;
    }
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev <= 1) {
          setTimeUp(true);
          handleSaveResult(answersRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [phase, remainingSeconds, allAnswered, handleSaveResult]);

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
      course.shuffleOptions,
    );
    setQuizQuestions(questions);
    setAnswers({});
    setRemainingSeconds(desired * 60);
    setTimeUp(false);
    setShowReview(false);
    setCurrentIndex(0);
    setPhase("quiz");
  };

  const handleSelect = (questionIndex, optionKey) => {
    if (isReview || phase !== "quiz" || answers[questionIndex]) {
      return;
    }
    const nextAnswers = {
      ...answers,
      [questionIndex]: optionKey,
    };
    setAnswers((prev) => ({
      ...prev,
      [questionIndex]: optionKey,
    }));
    if (Object.keys(nextAnswers).length === quizQuestions.length) {
      handleSaveResult(nextAnswers);
    }
  };

  const handleReset = () => {
    setPhase("setup");
    setQuizQuestions([]);
    setAnswers({});
    setRemainingSeconds(0);
    setTimeUp(false);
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
    setCurrentIndex((prev) => Math.min(prev + 1, lastIndex));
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
              <label htmlFor="question-count">Số câu hỏi</label>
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
                    className={`history-card ${parseFloat(item.score) >= 5 ? "pass" : "fail"}`}
                    onClick={() => handleViewHistoryDetail(item)}
                  >
                    <div className="card-score">{item.score}</div>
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
              <span className="summary-label">Số câu đúng</span>
              <span className="summary-value">
                {selectedHistoryItem.correctCount}
              </span>
            </div>
            <div className="summary-item wrong">
              <span className="summary-label">Số câu sai</span>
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
                {selectedHistoryItem.score}/10
              </span>
            </div>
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
            {selectedHistoryItem.questions.map((item, index) => {
              if (reviewFilter === "correct" && !item.isCorrect) return null;
              if (reviewFilter === "wrong" && item.isCorrect) return null;

              const selectedOption = item.options.find(
                (opt) => opt.key === item.userAnswer,
              );
              return (
                <div
                  key={index}
                  className={`review-item ${item.isCorrect ? "review-correct" : "review-wrong"}`}
                >
                  <p className="review-index">Câu {index + 1}</p>
                  <div className="review-question">
                    {renderQuestionContent(item.question)}
                  </div>
                  <p
                    className={`review-answer ${item.isCorrect ? "correct" : "wrong"}`}
                  >
                    Bạn chọn:{" "}
                    {item.userAnswer
                      ? `${item.userAnswer.toUpperCase()}. ${selectedOption?.text || ""}`
                      : "Chưa trả lời"}
                  </p>
                  {!item.isCorrect && (
                    <p className="review-answer correct-answer">
                      {item.suggestedAnswer ? "Đáp án gợi ý" : "Đáp án đúng"}{" "}
                      {formatCorrectAnswers(item)}
                    </p>
                  )}
                  {item.isCorrect && (
                    <p className="review-answer correct-answer">✓ Chính xác!</p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <section className="quiz">
          <div className="panel quiz-header">
            <div>
              <p className="meta-label">Thời gian còn lại</p>
              <p className={`timer ${remainingSeconds <= 60 ? "urgent" : ""}`}>
                {formatTime(remainingSeconds)}
              </p>
            </div>
            <div>
              <p className="meta-label">Tiến độ</p>
              <p className="meta-value">
                {answeredCount} / {quizQuestions.length}
              </p>
              <p className="meta-sub">
                Câu {currentIndex + 1} / {quizQuestions.length}
              </p>
            </div>
            <div>
              <p className="meta-label">Chế độ</p>
              <p className="meta-value">{statusLabel}</p>
            </div>
            <button className="ghost" type="button" onClick={handleReset}>
              Tạo bài mới
            </button>
          </div>

          {timeUp && (
            <div className="notice danger">
              Hết thời gian làm bài. Hãy xem lại các câu đã trả lời.
            </div>
          )}
          {allAnswered && !timeUp && (
            <div className="notice success">
              Hoàn thành bài thi, chúc các bạn thi tốt.
            </div>
          )}

          {currentQuestion && (
            <div className="question-single">
              <article className="question-card">
                <div className="question-meta">
                  <span className="index">Câu {currentIndex + 1}</span>
                  <span className="topic">
                    {currentQuestion.chapter} / {currentQuestion.topic}
                  </span>
                </div>
                <div className="question-text">
                  {renderQuestionContent(currentQuestion.question)}
                </div>
                <div className="options">
                  {currentQuestion.options.map((option) => {
                    const selectedAnswer = answers[currentIndex];
                    const isChosen = selectedAnswer === option.key;
                    const optionIsCorrect = isCorrectAnswer(currentQuestion, option.key);
                    const isCorrect = selectedAnswer && optionIsCorrect;
                    const isWrong = isChosen && !optionIsCorrect;
                    return (
                      <button
                        key={option.key}
                        type="button"
                        className={`option ${isChosen ? "picked" : ""} ${
                          isCorrect ? "correct" : ""
                        } ${isWrong ? "wrong" : ""}`}
                        onClick={() => handleSelect(currentIndex, option.key)}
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
                </div>
                {(answers[currentIndex] || (isReview && currentQuestion.suggestedAnswer)) &&
                  (currentQuestion.explanation || currentQuestion.suggestedAnswer) && (
                    <details key={currentQuestion.id} className="explain" open>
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
                  disabled={currentIndex === lastIndex}
                >
                  Câu tiếp theo
                </button>
              </div>
            </div>
          )}

          {currentIndex === lastIndex && (
            <div className="quiz-actions">
              <button
                className="primary"
                type="button"
                onClick={() => setShowReview((prev) => !prev)}
                disabled={!answeredCount}
              >
                {showReview ? "Ẩn tổng kết" : "Xem tổng kết"}
              </button>
            </div>
          )}

          {showReview && (
            <section className="panel review">
              <h2>Tổng kết bài làm</h2>
              {(() => {
                const correctCount = quizQuestions.filter(
                  (item, index) => isCorrectAnswer(item, answers[index]),
                ).length;
                const wrongCount = answeredCount - correctCount;
                const score = (
                  (correctCount / quizQuestions.length) *
                  10
                ).toFixed(1);
                return (
                  <div className="review-summary">
                    <div className="summary-item correct">
                      <span className="summary-label">Số câu đúng</span>
                      <span className="summary-value">{correctCount}</span>
                    </div>
                    <div className="summary-item wrong">
                      <span className="summary-label">Số câu sai</span>
                      <span className="summary-value">{wrongCount}</span>
                    </div>
                    <div className="summary-item">
                      <span className="summary-label">Chưa trả lời</span>
                      <span className="summary-value">
                        {quizQuestions.length - answeredCount}
                      </span>
                    </div>
                    <div className="summary-item score">
                      <span className="summary-label">Điểm số</span>
                      <span className="summary-value">{score}/10</span>
                    </div>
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
                {quizQuestions.map((item, index) => {
                  const selectedAnswer = answers[index];
                  const isCorrect = isCorrectAnswer(item, selectedAnswer);

                  // Filter logic
                  if (reviewFilter === "correct" && !isCorrect) return null;
                  if (reviewFilter === "wrong" && isCorrect) return null;

                  const selectedOption = item.options.find(
                    (opt) => opt.key === selectedAnswer,
                  );
                  return (
                    <div
                      key={`${item.id}-review`}
                      className={`review-item ${isCorrect ? "review-correct" : "review-wrong"}`}
                    >
                      <p className="review-index">Câu {index + 1}</p>
                      <div className="review-question">
                        {renderQuestionContent(item.question)}
                      </div>
                      <p
                        className={`review-answer ${isCorrect ? "correct" : "wrong"}`}
                      >
                        Bạn chọn:{" "}
                        {selectedAnswer
                          ? `${selectedAnswer.toUpperCase()}. ${selectedOption?.text || ""}`
                          : "Chưa trả lời"}
                      </p>
                      {!isCorrect && (
                        <p className="review-answer correct-answer">
                          {item.suggestedAnswer ? "Đáp án gợi ý" : "Đáp án đúng"}{" "}
                          {formatCorrectAnswers(item)}
                        </p>
                      )}
                      {isCorrect && (
                        <p className="review-answer correct-answer">
                          ✓ Chính xác!
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </section>
      )}
    </>
  );
}

export default App;
