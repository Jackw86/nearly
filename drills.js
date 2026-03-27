/*
  PitchIQ · drills.js
  Quiz engine — renders questions, handles answer selection, scoring, completion.
  Exposes window.__drills = { start, startByIds, startByCategory, hasSession, render }
*/

import { getRandomQuestions, QUESTIONS } from './data-questions.js';

let session = { questions: [], current: 0, correct: 0, answered: false, active: false };

window.__drillsJSActive = true;

// ── Session state ──
function hasSession() { return session.active && session.questions.length > 0; }

function renderQuestion() {
  const q         = session.questions[session.current];
  if (!q) return;
  const total     = session.questions.length;
  const qEl       = document.getElementById('drill-question');
  const answersEl = document.getElementById('drill-answers');
  const progBar   = document.getElementById('drill-progress-bar');
  const progLabel = document.getElementById('drill-progress-label');
  const drillCard = document.getElementById('drill-card');
  const feedback  = document.getElementById('drill-feedback');

  if (!qEl || !answersEl) return;

  session.answered = false;

  if (drillCard) { drillCard.style.display = ''; drillCard.style.opacity = '1'; }
  if (feedback)  feedback.classList.add('hidden');

  qEl.textContent = q.q;
  if (progLabel) progLabel.textContent = `${session.current + 1} / ${total}`;
  if (progBar && window.gsap) gsap.to(progBar, { width: (session.current / total * 100) + '%', duration: 0.45, ease: 'power2.out' });

  answersEl.innerHTML = '';
  q.opts.forEach((opt, i) => {
    const card = document.createElement('div');
    card.className = 'answer-card';
    card.textContent = opt;
    card.addEventListener('pointerdown', () => { if(window.gsap) gsap.to(card,{scale:0.97,duration:0.08}); });
    card.addEventListener('pointerup',   () => { if(window.gsap) gsap.to(card,{scale:1,duration:0.15,ease:'back.out(2)'}); });
    card.addEventListener('click', () => selectAnswer(i, q.ans, q.xp || 10));
    answersEl.appendChild(card);
  });

  // Stagger reveal answer cards only
  if (window.gsap) {
    gsap.fromTo(answersEl.querySelectorAll('.answer-card'),
      { opacity:0, x:-12 },
      { opacity:1, x:0, duration:0.28, ease:'power2.out', stagger:0.06, clearProps:'all' }
    );
  }
}

function selectAnswer(chosen, correct, xpReward) {
  if (session.answered) return;
  session.answered = true;
  const isCorrect  = chosen === correct;
  if (isCorrect) session.correct++;

  const answersEl = document.getElementById('drill-answers');
  if (!answersEl) return;
  const cards = answersEl.querySelectorAll('.answer-card');
  cards.forEach(c => { c.style.pointerEvents = 'none'; });
  if (cards[correct]) cards[correct].classList.add('correct');
  if (!isCorrect && cards[chosen]) cards[chosen].classList.add('wrong');
  if (window.markAnswerCard && cards[chosen]) window.markAnswerCard(cards[chosen], isCorrect);
  if (navigator.vibrate) navigator.vibrate(isCorrect ? [10,40,10] : [30]);

  setTimeout(() => showFeedback(isCorrect, xpReward), 350);
}

function showFeedback(isCorrect, xpReward) {
  const drillCard = document.getElementById('drill-card');
  const feedback  = document.getElementById('drill-feedback');
  const iconEl    = document.getElementById('drill-feedback-icon');
  const msgEl     = document.getElementById('drill-feedback-msg');
  const detailEl  = document.getElementById('drill-feedback-detail');
  if (!feedback) return;

  const q = session.questions[session.current];

  function showPanel() {
    feedback.classList.remove('hidden');
    feedback.style.opacity = '0';
    if (iconEl) iconEl.innerHTML = isCorrect
      ? `<svg class="icon" width="48" height="48" viewBox="0 0 24 24" stroke-width="1.7" style="stroke:var(--c-cyan);display:block;margin:0 auto;"><circle cx="12" cy="12" r="10" opacity="0.3"/><polyline points="7,12.5 10.5,16 17,9"/></svg>`
      : `<svg class="icon" width="48" height="48" viewBox="0 0 24 24" stroke-width="1.7" style="stroke:#f87171;display:block;margin:0 auto;"><circle cx="12" cy="12" r="10" opacity="0.3"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/></svg>`;
    if (msgEl)    msgEl.textContent    = isCorrect ? 'Correct!' : 'Not quite…';
    if (detailEl) detailEl.textContent = isCorrect ? `+${xpReward} XP earned` : `Answer: ${q ? q.opts[q.ans] : ''}`;
    if (window.gsap) gsap.to(feedback, { opacity:1, y:0, duration:0.3, ease:'power2.out' });

    if (isCorrect && window.coreAPI) window.coreAPI.addXP(xpReward);

    // Clone next button to clear old listeners
    const nextBtn = document.getElementById('btn-drill-next');
    if (nextBtn) {
      const fresh = nextBtn.cloneNode(true);
      nextBtn.parentNode.replaceChild(fresh, nextBtn);
      fresh.addEventListener('click', () => {
        session.current++;
        if (session.current < session.questions.length) {
          renderQuestion();
        } else {
          endSession();
        }
      });
    }
  }

  if (drillCard) {
    if (window.gsap) {
      gsap.to(drillCard, { opacity:0, y:-8, duration:0.2, ease:'power2.in', onComplete: () => {
        drillCard.style.display = 'none';
        showPanel();
      }});
    } else { drillCard.style.display = 'none'; showPanel(); }
  } else { showPanel(); }
}

function endSession() {
  session.active = false;
  const total   = session.questions.length;
  const correct = session.correct;
  const pct     = Math.round((correct / Math.max(1, total)) * 100);
  if (window.coreAPI) window.coreAPI.completeDrill(correct, total);
  if (window.__showQuizResult) window.__showQuizResult(correct, total, correct * 8);
  else if (window.pitchIQTransition) window.pitchIQTransition('screen-quiz-result');
  if (correct === total && window.launchConfetti) window.launchConfetti(50);
}

function startSession(count = 10, targetScreen = 'screen-drills') {
  session = {
    questions: getRandomQuestions(count),
    current:   0, correct: 0, answered: false, active: true,
  };
  if (window.pitchIQTransition) {
    // Use base transition to avoid the auto-start wrapper re-triggering
    const base = window._basePitchIQTransition || window.pitchIQTransition;
    base(targetScreen, () => { setTimeout(renderQuestion, 80); });
  } else {
    renderQuestion();
  }
}

function startByIds(questionIds, targetScreen = 'screen-drills') {
  const qs = questionIds.map(id => QUESTIONS.find(q => q.id === id)).filter(Boolean);
  session = { questions: qs.length ? qs : getRandomQuestions(5), current:0, correct:0, answered:false, active:true };
  const base = window._basePitchIQTransition || window.pitchIQTransition;
  if (base) base(targetScreen, () => { setTimeout(renderQuestion, 80); });
  else renderQuestion();
}

function startByCategory(catId, count = 10, targetScreen = 'screen-drills') {
  session = { questions: getRandomQuestions(count, catId), current:0, correct:0, answered:false, active:true };
  const base = window._basePitchIQTransition || window.pitchIQTransition;
  if (base) base(targetScreen, () => { setTimeout(renderQuestion, 80); });
  else renderQuestion();
}

window.__drills = { start: startSession, render: renderQuestion, hasSession,
                    startByIds, startByCategory };
