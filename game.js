(() => {
  "use strict";

  const STORAGE_KEY = "jp_academy_adventure_v1";
  const MAX_HP = 100;
  const SCORE_PER_CORRECT = 50;
  const HP_PENALTY = 10;
  const SCORE_PER_LEVEL = 150;
  const OPTION_LABELS = ["A", "B", "C", "D"];

  const vocab = Array.isArray(window.N5_VOCABULARY) ? window.N5_VOCABULARY : [];

  /**
   * Web Audio API 音效合成器（不使用外部音效檔案）
   */
  const SoundFX = (() => {
    let ctx = null;

    function getContext() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!ctx) {
        ctx = new AudioCtx();
      }
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      return ctx;
    }

    function playTone({ freq, startOffset = 0, duration = 0.16, type = "sine", volume = 0.14, endFreq = null }) {
      const audioCtx = getContext();
      if (!audioCtx) return;

      const now = audioCtx.currentTime + startOffset;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(audioCtx.destination);

      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    return {
      playCorrect() {
        // 清脆明亮的三連音＋高音鈴響
        playTone({ freq: 523.25, startOffset: 0, duration: 0.14, type: "triangle", volume: 0.15 });
        playTone({ freq: 659.25, startOffset: 0.08, duration: 0.14, type: "triangle", volume: 0.15 });
        playTone({ freq: 783.99, startOffset: 0.16, duration: 0.2, type: "sine", volume: 0.16 });
        playTone({ freq: 1046.5, startOffset: 0.24, duration: 0.28, type: "sine", volume: 0.14 });
      },
      playWrong() {
        // 柔和低沉的提醒音
        playTone({ freq: 260, endFreq: 210, startOffset: 0, duration: 0.16, type: "sawtooth", volume: 0.07 });
        playTone({ freq: 195, endFreq: 155, startOffset: 0.13, duration: 0.22, type: "triangle", volume: 0.1 });
      },
      playHint() {
        playTone({ freq: 587.33, startOffset: 0, duration: 0.11, type: "sine", volume: 0.1 });
        playTone({ freq: 880, startOffset: 0.07, duration: 0.15, type: "sine", volume: 0.09 });
      },
      playSelect() {
        playTone({ freq: 440, startOffset: 0, duration: 0.06, type: "sine", volume: 0.06 });
      }
    };
  })();

  /**
   * Web Speech API 日語發音朗讀器（lang: 'ja-JP'）
   */
  const SpeechFX = (() => {
    function isSupported() {
      return typeof window !== "undefined" && "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function";
    }

    function pickJapaneseVoice() {
      if (!isSupported()) return null;
      const voices = window.speechSynthesis.getVoices();
      if (!Array.isArray(voices) || voices.length === 0) return null;
      return (
        voices.find((v) => v.lang && v.lang.toLowerCase() === "ja-jp") ||
        voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("ja")) ||
        null
      );
    }

    function speak(text) {
      if (!isSupported() || !text) return false;
      try {
        window.speechSynthesis.cancel();
        const utterance = new window.SpeechSynthesisUtterance(text);
        utterance.lang = "ja-JP";
        utterance.rate = 0.92;
        utterance.pitch = 1.02;
        const jaVoice = pickJapaneseVoice();
        if (jaVoice) {
          utterance.voice = jaVoice;
        }
        window.speechSynthesis.speak(utterance);
        return true;
      } catch (_) {
        return false;
      }
    }

    return { isSupported, speak };
  })();

  // 遊戲狀態
  const state = {
    hp: MAX_HP,
    score: 0,
    combo: 0,
    totalAnswered: 0,
    totalCorrect: 0,
    masteryCelebrated: false,
    unlockedIds: [],
    lastQuestionId: null,
    soundEnabled: true,
    currentQuestion: null,
    currentOptions: [],
    selectedOptionId: null,
    hintUsed: false,
    answered: false,
    vocabFilter: "all"
  };

  // DOM 參照
  const el = {
    hpText: document.getElementById("hp-text"),
    hpBarFill: document.getElementById("hp-bar-fill"),
    scoreText: document.getElementById("score-text"),
    learnedText: document.getElementById("learned-text"),
    comboBadge: document.getElementById("combo-badge"),
    playerLevelText: document.getElementById("player-level-text"),
    systemMessage: document.getElementById("system-message"),
    campusPanel: document.getElementById("campus-panel"),
    speechSpeaker: document.getElementById("speech-speaker"),
    speechText: document.getElementById("speech-text"),
    categoryTag: document.getElementById("category-tag"),
    questionPrompt: document.getElementById("question-prompt"),
    hintBox: document.getElementById("hint-box"),
    hintText: document.getElementById("hint-text"),
    optionsGrid: document.getElementById("options-grid"),
    feedbackBanner: document.getElementById("feedback-banner"),
    feedbackTitle: document.getElementById("feedback-title"),
    feedbackDetail: document.getElementById("feedback-detail"),
    feedbackSpeakBtn: document.getElementById("feedback-speak-btn"),
    hintBtn: document.getElementById("hint-btn"),
    confirmBtn: document.getElementById("confirm-btn"),
    nextBtn: document.getElementById("next-btn"),
    soundToggleBtn: document.getElementById("sound-toggle-btn"),
    vocabBtn: document.getElementById("vocab-btn"),
    vocabModal: document.getElementById("vocab-modal"),
    closeVocabBtn: document.getElementById("close-vocab-btn"),
    closeVocabFooterBtn: document.getElementById("close-vocab-footer-btn"),
    vocabProgressText: document.getElementById("vocab-progress-text"),
    vocabList: document.getElementById("vocab-list"),
    resetProgressBtn: document.getElementById("reset-progress-btn"),
    filterTabs: document.querySelectorAll(".filter-tab"),
    restModal: document.getElementById("rest-modal"),
    recoverHpBtn: document.getElementById("recover-hp-btn"),
    fullRestartBtn: document.getElementById("full-restart-btn"),
    helpBtn: document.getElementById("help-btn"),
    helpModal: document.getElementById("help-modal"),
    closeHelpBtn: document.getElementById("close-help-btn"),
    closeHelpFooterBtn: document.getElementById("close-help-footer-btn"),
    masteryModal: document.getElementById("mastery-modal"),
    masteryScoreText: document.getElementById("mastery-score-text"),
    masteryAccuracyText: document.getElementById("mastery-accuracy-text"),
    continueReviewBtn: document.getElementById("continue-review-btn"),
    masteryRestartBtn: document.getElementById("mastery-restart-btn")
  };

  function loadProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      const validIds = new Set(vocab.map((item) => item.id));

      if (typeof saved.hp === "number" && Number.isFinite(saved.hp)) {
        state.hp = Math.max(0, Math.min(MAX_HP, Math.round(saved.hp)));
      }
      if (typeof saved.score === "number" && Number.isFinite(saved.score)) {
        state.score = Math.max(0, Math.round(saved.score));
      }
      if (typeof saved.combo === "number" && Number.isFinite(saved.combo)) {
        state.combo = Math.max(0, Math.round(saved.combo));
      }
      if (typeof saved.totalAnswered === "number" && Number.isFinite(saved.totalAnswered)) {
        state.totalAnswered = Math.max(0, Math.round(saved.totalAnswered));
      }
      if (typeof saved.totalCorrect === "number" && Number.isFinite(saved.totalCorrect)) {
        state.totalCorrect = Math.max(0, Math.round(saved.totalCorrect));
      }
      if (typeof saved.masteryCelebrated === "boolean") {
        state.masteryCelebrated = saved.masteryCelebrated;
      }
      if (Array.isArray(saved.unlockedIds)) {
        state.unlockedIds = Array.from(new Set(saved.unlockedIds.filter((id) => validIds.has(id))));
      }
      if (typeof saved.lastQuestionId === "string" && validIds.has(saved.lastQuestionId)) {
        state.lastQuestionId = saved.lastQuestionId;
      }
      if (typeof saved.soundEnabled === "boolean") {
        state.soundEnabled = saved.soundEnabled;
      }
    } catch (_) {
      // 若 localStorage 資料毀損則維持預設值
    }
  }

  function saveProgress() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          hp: state.hp,
          score: state.score,
          combo: state.combo,
          totalAnswered: state.totalAnswered,
          totalCorrect: state.totalCorrect,
          masteryCelebrated: state.masteryCelebrated,
          unlockedIds: state.unlockedIds,
          lastQuestionId: state.lastQuestionId,
          soundEnabled: state.soundEnabled
        })
      );
    } catch (_) {
      // 忽略無痕模式等儲存限制
    }
  }

  function shuffleArray(list) {
    const arr = [...list];
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function getPlayerLevel() {
    return 1 + Math.floor(state.score / SCORE_PER_LEVEL);
  }

  function getAccuracyPercent() {
    if (state.totalAnswered === 0) return 100;
    return Math.round((state.totalCorrect / state.totalAnswered) * 100);
  }

  function setCampusMood(mood, speaker, message) {
    el.campusPanel.classList.remove("state-happy", "state-hurt");
    if (mood === "happy") {
      el.campusPanel.classList.add("state-happy");
    } else if (mood === "hurt") {
      el.campusPanel.classList.add("state-hurt");
    }
    if (speaker) {
      el.speechSpeaker.textContent = speaker;
    }
    if (message) {
      el.speechText.textContent = message;
    }
  }

  function setSystemMessage(text) {
    el.systemMessage.textContent = text;
  }

  function speakWord(wordText) {
    const ok = SpeechFX.speak(wordText);
    if (!ok) {
      setSystemMessage("目前瀏覽器不支援日語語音朗讀功能（SpeechSynthesis）。");
    }
  }

  function renderStatusBar() {
    el.hpText.textContent = `${state.hp}/${MAX_HP}`;
    const hpPercent = Math.max(0, Math.min(100, (state.hp / MAX_HP) * 100));
    el.hpBarFill.style.width = `${hpPercent}%`;
    el.hpBarFill.classList.toggle("low", state.hp <= 30);

    el.scoreText.textContent = String(state.score);
    el.learnedText.textContent = `${state.unlockedIds.length}/${vocab.length}`;
    el.playerLevelText.textContent = `小明 Lv.${getPlayerLevel()}`;

    if (state.combo >= 2) {
      el.comboBadge.textContent = `🔥 連勝 x${state.combo}`;
      el.comboBadge.classList.remove("hidden");
    } else {
      el.comboBadge.classList.add("hidden");
    }

    el.soundToggleBtn.textContent = state.soundEnabled ? "🔊 音效開" : "🔇 音效關";
    el.soundToggleBtn.setAttribute("aria-pressed", String(state.soundEnabled));
  }

  /**
   * 隨機抽取一題，且不與上一題重複，並組出 4 個選項
   */
  function loadNextQuestion() {
    if (vocab.length < 4) return;

    const pool = vocab.filter((item) => item.id !== state.lastQuestionId);
    const chosen = pool[Math.floor(Math.random() * pool.length)];

    const distractors = shuffleArray(vocab.filter((item) => item.id !== chosen.id)).slice(0, 3);
    const options = shuffleArray([chosen, ...distractors]);

    state.currentQuestion = chosen;
    state.currentOptions = options;
    state.lastQuestionId = chosen.id;
    state.selectedOptionId = null;
    state.hintUsed = false;
    state.answered = false;

    saveProgress();
    renderQuestion();
  }

  function renderQuestion() {
    const q = state.currentQuestion;
    if (!q) return;

    el.categoryTag.textContent = q.category;
    el.questionPrompt.textContent = q.meaning;

    // 重置提示與回饋區
    el.hintBox.classList.add("hidden");
    el.hintText.textContent = "";
    el.feedbackBanner.classList.add("hidden");
    el.feedbackBanner.classList.remove("is-correct", "is-wrong");

    // 按鈕狀態
    el.hintBtn.disabled = false;
    el.confirmBtn.disabled = true;
    el.confirmBtn.classList.remove("hidden");
    el.nextBtn.classList.add("hidden");

    // 繪製 4 個日文選項（含平假名與羅馬拼音）
    el.optionsGrid.innerHTML = "";
    state.currentOptions.forEach((opt, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn";
      btn.dataset.optionId = opt.id;
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", "false");

      const badge = document.createElement("span");
      badge.className = "option-badge";
      badge.textContent = OPTION_LABELS[idx];

      const textWrap = document.createElement("span");
      textWrap.className = "option-text-wrap";

      const hiragana = document.createElement("span");
      hiragana.className = "option-hiragana";
      hiragana.textContent = opt.hiragana;

      const romaji = document.createElement("span");
      romaji.className = "option-romaji";
      romaji.textContent = opt.romaji;

      textWrap.append(hiragana, romaji);
      btn.append(badge, textWrap);

      btn.addEventListener("click", () => selectOption(opt.id));
      el.optionsGrid.appendChild(btn);
    });

    setCampusMood(
      "normal",
      "柴犬同學",
      `「${q.meaning}」用日文怎麼說呢？選好後按「確認答案」吧！`
    );
    setSystemMessage("選擇一個日文選項後按下「確認答案」，答對獲得積分與單字卡。");
  }

  function selectOption(optionId) {
    if (state.answered) return;
    state.selectedOptionId = optionId;

    if (state.soundEnabled) {
      SoundFX.playSelect();
    }

    const buttons = el.optionsGrid.querySelectorAll(".option-btn");
    buttons.forEach((btn) => {
      const isSelected = btn.dataset.optionId === optionId;
      btn.classList.toggle("selected", isSelected);
      btn.setAttribute("aria-checked", String(isSelected));
    });

    el.confirmBtn.disabled = false;
  }

  function showHint() {
    if (state.answered || state.hintUsed || !state.currentQuestion) return;
    state.hintUsed = true;
    el.hintBtn.disabled = true;

    if (state.soundEnabled) {
      SoundFX.playHint();
    }

    el.hintText.textContent = state.currentQuestion.context;
    el.hintBox.classList.remove("hidden");

    setCampusMood("normal", "小明", "我看看這個單字的使用情境提示，應該很有幫助！");
    setSystemMessage("已顯示使用情境提示，請選出最符合的日文選項。");
  }

  function confirmAnswer() {
    if (state.answered || !state.selectedOptionId || !state.currentQuestion) return;

    state.answered = true;
    el.hintBtn.disabled = true;
    el.confirmBtn.classList.add("hidden");
    el.nextBtn.classList.remove("hidden");

    const q = state.currentQuestion;
    const isCorrect = state.selectedOptionId === q.id;
    const previousLevel = getPlayerLevel();

    state.totalAnswered += 1;

    // 標記選項對錯狀態
    const buttons = el.optionsGrid.querySelectorAll(".option-btn");
    buttons.forEach((btn) => {
      btn.disabled = true;
      const id = btn.dataset.optionId;
      if (id === q.id) {
        btn.classList.add("correct");
      } else if (id === state.selectedOptionId && !isCorrect) {
        btn.classList.add("wrong");
      }
    });

    let shouldOpenMastery = false;

    if (isCorrect) {
      state.score += SCORE_PER_CORRECT;
      state.combo += 1;
      state.totalCorrect += 1;

      const isNewUnlock = !state.unlockedIds.includes(q.id);
      if (isNewUnlock) {
        state.unlockedIds.push(q.id);
      }

      if (state.soundEnabled) {
        SoundFX.playCorrect();
      }

      const newLevel = getPlayerLevel();
      const leveledUpText = newLevel > previousLevel ? ` 🎉 升級成 Lv.${newLevel}！` : "";
      const comboText = state.combo >= 2 ? ` 🔥 ${state.combo} 連勝！` : "";
      const unlockText = isNewUnlock
        ? `成功解鎖新單字卡「${q.hiragana}」！`
        : `單字「${q.hiragana}」複習成功！`;

      el.feedbackBanner.classList.add("is-correct");
      el.feedbackTitle.textContent = `⭕ 答對了！+${SCORE_PER_CORRECT} 分${comboText}${leveledUpText}`;
      el.feedbackDetail.textContent = `${unlockText} 漢字：${q.kanji} ｜ 羅馬拼音：${q.romaji} ｜ 中文：${q.meaning}`;
      el.feedbackBanner.classList.remove("hidden");

      const allUnlocked = state.unlockedIds.length === vocab.length;
      if (allUnlocked && !state.masteryCelebrated) {
        state.masteryCelebrated = true;
        shouldOpenMastery = true;
      }

      if (isNewUnlock && allUnlocked) {
        setCampusMood("happy", "柴犬同學", "太厲害了！20 個 N5 單字卡全部收集完成汪！");
        setSystemMessage("恭喜達成「全單字制霸」！點擊「🔊 聽發音」還能複習唸法。");
      } else if (state.combo >= 5) {
        setCampusMood("happy", "柴犬同學", `太神啦！已經連續答對 ${state.combo} 題，簡直是日語小達人！`);
        setSystemMessage(`🔥 ${state.combo} 連勝達成！答對獲得 ${SCORE_PER_CORRECT} 分！`);
      } else if (state.combo >= 2) {
        setCampusMood("happy", "小明", `連續答對 ${state.combo} 題了！繼續保持這個節奏！`);
        setSystemMessage(`🔥 ${state.combo} 連勝！氣勢如虹，再接再厲！`);
      } else {
        setCampusMood("happy", "小明", `太棒了！答對「${q.hiragana}」，獲得 ${SCORE_PER_CORRECT} 分！`);
        setSystemMessage(`答對獲得 ${SCORE_PER_CORRECT} 積分與單字卡進度！`);
      }
    } else {
      state.hp = Math.max(0, state.hp - HP_PENALTY);
      state.combo = 0;

      if (state.soundEnabled) {
        SoundFX.playWrong();
      }

      el.feedbackBanner.classList.add("is-wrong");
      el.feedbackTitle.textContent = `❌ 答錯了！扣 ${HP_PENALTY} HP`;
      el.feedbackDetail.textContent = `正確答案是：${q.hiragana}（${q.romaji}）｜ 漢字：${q.kanji} ｜ 中文：${q.meaning}`;
      el.feedbackBanner.classList.remove("hidden");

      setCampusMood("hurt", "柴犬同學", `沒關係！記住「${q.meaning}」是「${q.hiragana}」，下次一定對！`);
      setSystemMessage(`答錯扣除 ${HP_PENALTY} HP（連勝歸零），可點擊「🔊 聽發音」加深記憶。`);
    }

    saveProgress();
    renderStatusBar();

    if (state.hp === 0) {
      openRestModal();
    } else if (shouldOpenMastery) {
      openMasteryModal();
    }
  }

  function renderVocabModal() {
    const unlockedSet = new Set(state.unlockedIds);
    el.vocabProgressText.textContent = `已解鎖 ${state.unlockedIds.length} / ${vocab.length} 個 N5 單字`;

    const filtered = vocab.filter((item) => {
      const isUnlocked = unlockedSet.has(item.id);
      if (state.vocabFilter === "unlocked") return isUnlocked;
      if (state.vocabFilter === "locked") return !isUnlocked;
      return true;
    });

    el.vocabList.innerHTML = "";

    if (filtered.length === 0) {
      const empty = document.createElement("p");
      empty.style.gridColumn = "1 / -1";
      empty.style.textAlign = "center";
      empty.style.color = "#5c4b41";
      empty.textContent =
        state.vocabFilter === "unlocked"
          ? "目前還沒有解鎖任何單字，快去挑戰答題吧！"
          : "太厲害了！所有單字都已經解鎖完畢！";
      el.vocabList.appendChild(empty);
      return;
    }

    filtered.forEach((item) => {
      const isUnlocked = unlockedSet.has(item.id);
      const card = document.createElement("article");
      card.className = `vocab-item ${isUnlocked ? "unlocked" : "locked"}`;

      const top = document.createElement("div");
      top.className = "vocab-item-top";

      const title = document.createElement("div");
      if (isUnlocked) {
        title.innerHTML = `<span class="vocab-jp">${item.hiragana}</span><span class="vocab-kanji">${item.kanji}</span>`;
      } else {
        title.innerHTML = `<span class="vocab-jp">？？？</span>`;
      }

      const actionsWrap = document.createElement("div");
      actionsWrap.className = "vocab-item-actions";

      if (isUnlocked) {
        const speakBtn = document.createElement("button");
        speakBtn.type = "button";
        speakBtn.className = "speak-btn";
        speakBtn.title = `朗讀 ${item.hiragana}`;
        speakBtn.innerHTML = `<span aria-hidden="true">🔊</span> 聽發音`;
        speakBtn.addEventListener("click", () => speakWord(item.hiragana));
        actionsWrap.appendChild(speakBtn);
      }

      const chip = document.createElement("span");
      chip.className = `vocab-status-chip ${isUnlocked ? "is-unlocked" : "is-locked"}`;
      chip.textContent = isUnlocked ? "已解鎖" : "未解鎖";
      actionsWrap.appendChild(chip);

      top.append(title, actionsWrap);

      const meta = document.createElement("div");
      meta.className = "vocab-meta";
      if (isUnlocked) {
        meta.innerHTML = `<span class="vocab-meaning">${item.meaning}</span> ・ ${item.romaji} ・ ${item.category}`;
      } else {
        meta.textContent = `分類提示：${item.category}（在挑戰中答對即可解鎖）`;
      }

      card.append(top, meta);

      if (isUnlocked) {
        const ctx = document.createElement("p");
        ctx.className = "vocab-context";
        ctx.textContent = item.context;
        card.appendChild(ctx);
      }

      el.vocabList.appendChild(card);
    });
  }

  function openVocabModal() {
    renderVocabModal();
    el.vocabModal.classList.remove("hidden");
  }

  function closeVocabModal() {
    el.vocabModal.classList.add("hidden");
  }

  function openHelpModal() {
    el.helpModal.classList.remove("hidden");
  }

  function closeHelpModal() {
    el.helpModal.classList.add("hidden");
  }

  function openRestModal() {
    el.restModal.classList.remove("hidden");
  }

  function closeRestModal() {
    el.restModal.classList.add("hidden");
  }

  function openMasteryModal() {
    el.masteryScoreText.textContent = `${state.score} 分`;
    el.masteryAccuracyText.textContent = `${getAccuracyPercent()}% (${state.totalCorrect}/${state.totalAnswered})`;
    el.masteryModal.classList.remove("hidden");
  }

  function closeMasteryModal() {
    el.masteryModal.classList.add("hidden");
  }

  function isAnyModalOpen() {
    return (
      !el.vocabModal.classList.contains("hidden") ||
      !el.restModal.classList.contains("hidden") ||
      !el.helpModal.classList.contains("hidden") ||
      !el.masteryModal.classList.contains("hidden")
    );
  }

  function recoverHpInNurseOffice() {
    state.hp = MAX_HP;
    saveProgress();
    renderStatusBar();
    closeRestModal();
    setCampusMood("happy", "柴犬同學", "在保健室休息後體力恢復滿滿了！繼續挑戰吧！");
    setSystemMessage("HP 已恢復至 100/100，單字本進度已保留。");
    loadNextQuestion();
  }

  function resetAllProgress() {
    state.hp = MAX_HP;
    state.score = 0;
    state.combo = 0;
    state.totalAnswered = 0;
    state.totalCorrect = 0;
    state.masteryCelebrated = false;
    state.unlockedIds = [];
    state.lastQuestionId = null;
    saveProgress();
    renderStatusBar();
    closeRestModal();
    closeVocabModal();
    closeMasteryModal();
    loadNextQuestion();
    setSystemMessage("已重置冒險進度，從頭開始挑戰《日語學園冒險》！");
  }

  function bindEvents() {
    el.hintBtn.addEventListener("click", showHint);
    el.confirmBtn.addEventListener("click", confirmAnswer);
    el.nextBtn.addEventListener("click", loadNextQuestion);

    el.feedbackSpeakBtn.addEventListener("click", () => {
      if (state.currentQuestion) {
        speakWord(state.currentQuestion.hiragana);
      }
    });

    el.soundToggleBtn.addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      saveProgress();
      renderStatusBar();
      if (state.soundEnabled) {
        SoundFX.playSelect();
      }
    });

    // 單字本視窗
    el.vocabBtn.addEventListener("click", openVocabModal);
    el.closeVocabBtn.addEventListener("click", closeVocabModal);
    el.closeVocabFooterBtn.addEventListener("click", closeVocabModal);
    el.vocabModal.addEventListener("click", (event) => {
      if (event.target === el.vocabModal) {
        closeVocabModal();
      }
    });

    // 遊戲說明視窗
    el.helpBtn.addEventListener("click", openHelpModal);
    el.closeHelpBtn.addEventListener("click", closeHelpModal);
    el.closeHelpFooterBtn.addEventListener("click", closeHelpModal);
    el.helpModal.addEventListener("click", (event) => {
      if (event.target === el.helpModal) {
        closeHelpModal();
      }
    });

    // 全單字制霸視窗
    el.continueReviewBtn.addEventListener("click", closeMasteryModal);
    el.masteryRestartBtn.addEventListener("click", resetAllProgress);
    el.masteryModal.addEventListener("click", (event) => {
      if (event.target === el.masteryModal) {
        closeMasteryModal();
      }
    });

    el.filterTabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        state.vocabFilter = tab.dataset.filter;
        el.filterTabs.forEach((t) => {
          const active = t === tab;
          t.classList.toggle("active", active);
          t.setAttribute("aria-selected", String(active));
        });
        renderVocabModal();
      });
    });

    el.resetProgressBtn.addEventListener("click", () => {
      if (window.confirm("確定要清空所有分數與已解鎖單字紀錄嗎？")) {
        resetAllProgress();
      }
    });

    el.recoverHpBtn.addEventListener("click", recoverHpInNurseOffice);
    el.fullRestartBtn.addEventListener("click", resetAllProgress);

    // 鍵盤操作支援（1-4 選答案，Enter 確認或下一題，Esc 關閉彈窗）
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        if (!el.vocabModal.classList.contains("hidden")) closeVocabModal();
        if (!el.helpModal.classList.contains("hidden")) closeHelpModal();
        if (!el.masteryModal.classList.contains("hidden")) closeMasteryModal();
        return;
      }

      if (isAnyModalOpen()) {
        return;
      }

      if (["1", "2", "3", "4"].includes(event.key) && !state.answered) {
        const idx = Number(event.key) - 1;
        const target = state.currentOptions[idx];
        if (target) {
          selectOption(target.id);
        }
      } else if (event.key === "Enter") {
        if (!state.answered && state.selectedOptionId) {
          confirmAnswer();
        } else if (state.answered) {
          loadNextQuestion();
        }
      }
    });
  }

  function init() {
    loadProgress();
    renderStatusBar();
    bindEvents();
    loadNextQuestion();

    if (state.hp === 0) {
      openRestModal();
    }
  }

  init();
})();
