import React, { useEffect, useRef, useState } from 'react';
import { Sprout, Medal, Flag, LoaderCircle, X } from 'lucide-react';

const kg = (n) => (n / 1000).toLocaleString('zh-CN', { maximumFractionDigits: 3 });
const time = (value) =>
  value
    ? new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
    : '时间未记录';
const reportStatus = {
  pending: '待审核',
  dismissed: '未发现违规',
  removed: '已移除',
  unavailable: '动态已不存在',
};
const actions = {
  order_verify: '订单核销',
  order_cancel: '订单取消',
  post_delete: '管理员删除动态',
  report_review: '举报审核',
};
const resultLabel = (result) =>
  result.replace(
    /^(completed|cancelled|removed|dismissed|unavailable)/,
    (code) =>
      ({
        completed: '已核销',
        cancelled: '已取消',
        removed: '已移除',
        dismissed: '未发现违规',
        unavailable: '动态已不存在',
      })[code],
  );
function Action({ busy, children, ...props }) {
  return (
    <button {...props} disabled={busy || props.disabled} aria-busy={busy}>
      {busy && <LoaderCircle size={16} className="spin" />}
      {children}
    </button>
  );
}

export function GrowthPage({ api, state, busy, mutate }) {
  const [data, setData] = useState(null),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api('/api/growth')
      .then((d) => {
        if (active) {
          setData(d);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [state]);
  if (error)
    return (
      <p role="alert" className="form-error">
        {error}
      </p>
    );
  if (!data)
    return (
      <p className="loading-panel">
        <LoaderCircle className="spin" />
        正在加载绿色成长…
      </p>
    );
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow green">GROW A LITTLE GREENER</span>
          <h1>每一步，都向更好的自己</h1>
          <p>设置本周目标，收集成长徽章，参与绿色挑战。</p>
        </div>
      </div>
      <section className="section-panel growth-panel">
        <div className="section-title">
          <h2>
            <Sprout size={21} />
            本周低碳目标
          </h2>
          <span className="muted">
            {data.weekStart} 至 {data.weekEnd} · 北京时间
          </span>
        </div>
        <p>
          本周已模拟减排 <strong>{kg(data.weeklyGrams)} kg CO₂e</strong>
          。每周只能设置一次，目标与徽章不奖励积分。
        </p>
        {data.goal ? (
          <>
            <progress
              max={data.goal.target_grams}
              value={Math.min(data.goal.grams, data.goal.target_grams)}
              aria-label="本周目标进度"
            />
            <p className="green-text">
              目标 {kg(data.goal.target_grams)} kg CO₂e ·{' '}
              {data.goal.achieved
                ? '已达标，继续保持！'
                : `已完成 ${Math.min(100, Math.floor((data.goal.grams / data.goal.target_grams) * 100))}%`}
            </p>
          </>
        ) : (
          <form
            className="growth-form"
            onSubmit={(e) => {
              e.preventDefault();
              mutate(
                '/api/goals',
                { targetKg: Number(new FormData(e.currentTarget).get('targetKg')) },
                '本周目标已设置',
                false,
              );
            }}
          >
            <label>
              本周目标（kg CO₂e）
              <input
                type="number"
                name="targetKg"
                min="0.001"
                max="10000"
                step="0.001"
                required
                placeholder="例如 2"
              />
            </label>
            <Action busy={busy} className="btn primary">
              设置本周目标
            </Action>
          </form>
        )}
      </section>
      <section className="section-panel growth-panel">
        <div className="section-title">
          <h2>
            <Medal size={21} />
            我的徽章
          </h2>
          <span className="muted">达标自动授予，同一徽章仅一次</span>
        </div>
        <div className="badge-grid">
          {data.badges.map((b) => (
            <article key={b.code} className={`badge-card ${b.awardedAt ? 'earned' : ''}`}>
              <Medal size={30} />
              <h3>{b.name}</h3>
              <p>{b.description}</p>
              <small>{b.awardedAt ? `已获得 · ${time(b.awardedAt)}` : '继续出行，即可解锁'}</small>
            </article>
          ))}
        </div>
      </section>
      {state.user.role === 'admin' && (
        <ChallengeForm busy={busy} mutate={mutate} today={state.today} />
      )}
      <section className="section-panel growth-panel">
        <div className="section-title">
          <h2>
            <Flag size={21} />
            绿色挑战
          </h2>
          <span className="muted">完成后可领取管理员设置的积分奖励</span>
        </div>
        <p className="subtle-note">
          按北京时间的出发时间统计，开始时刻计入、结束时刻不计入。报名后统计整个活动期限内的有效出行，允许按规则补录；历史时间未知的记录不计入。奖励每人每项仅可领取一次，不占出行积分上限。
        </p>
        {!data.challenges.length && <p className="muted">暂未发布挑战，等待管理员创建。</p>}
        <div className="challenge-list">
          {data.challenges.map((c) => (
            <article className="challenge-card" key={c.id}>
              <div className="section-title">
                <h3>{c.name}</h3>
                <span className={`status ${c.phase === 'active' ? 'completed' : 'pending'}`}>
                  {{ upcoming: '未开始', active: '进行中', ended: '已结束' }[c.phase]}
                </span>
              </div>
              <p>{c.description}</p>
              <p className="muted">
                {c.starts_at.replace('T', ' ')} 至 {c.ends_at.replace('T', ' ')}（北京时间）
              </p>
              <p>
                目标 {kg(c.target_grams)} kg CO₂e · 奖励 <strong>{c.reward_points} 积分</strong>
              </p>
              {c.joined_at ? (
                <>
                  <progress
                    max={c.target_grams}
                    value={Math.min(c.grams, c.target_grams)}
                    aria-label={`${c.name}进度`}
                  />
                  <p>
                    {kg(c.grams)} / {kg(c.target_grams)} kg CO₂e ·{' '}
                    {c.achieved ? '已完成' : '已报名'}
                  </p>
                  <Action
                    busy={busy}
                    className="btn primary small"
                    disabled={!c.achieved || c.claimed}
                    onClick={() =>
                      mutate(
                        `/api/challenges/${c.id}/claim`,
                        {},
                        (r) => `挑战奖励已领取：${r.points} 积分`,
                        false,
                      )
                    }
                  >
                    {c.claimed ? '奖励已领取' : '领取挑战奖励'}
                  </Action>
                </>
              ) : (
                state.user.role === 'user' && (
                  <Action
                    busy={busy}
                    className="btn small"
                    disabled={c.phase === 'ended'}
                    onClick={() =>
                      mutate(`/api/challenges/${c.id}/join`, {}, '挑战报名成功', false)
                    }
                  >
                    {c.phase === 'ended' ? '报名已结束' : '报名挑战'}
                  </Action>
                )
              )}
            </article>
          ))}
        </div>
      </section>
    </>
  );
}

function ChallengeForm({ busy, mutate, today }) {
  return (
    <section className="section-panel growth-panel">
      <div className="section-title">
        <h2>发布绿色挑战</h2>
        <span className="muted">仅管理员可发布，发布后奖励与期限固定</span>
      </div>
      <form
        className="challenge-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const body = Object.fromEntries(new FormData(form));
          body.targetKg = Number(body.targetKg);
          body.rewardPoints = Number(body.rewardPoints);
          const r = await mutate('/api/admin/challenges', body, '挑战已发布', false);
          if (r) form.reset();
        }}
      >
        <label>
          挑战名称
          <input name="name" required maxLength={40} />
        </label>
        <label>
          目标减排量（kg CO₂e）
          <input
            name="targetKg"
            type="number"
            min="0.001"
            step="0.001"
            max="10000"
            required
            defaultValue="1"
          />
        </label>
        <label>
          开始时间（北京时间）
          <input name="startsAt" type="datetime-local" required defaultValue={`${today}T00:00`} />
        </label>
        <label>
          结束时间（北京时间）
          <input name="endsAt" type="datetime-local" required />
        </label>
        <label>
          完成奖励（积分）
          <input
            name="rewardPoints"
            type="number"
            min="0"
            max="10000"
            step="1"
            required
            defaultValue="20"
          />
        </label>
        <label>
          挑战说明
          <textarea name="description" maxLength={200} />
        </label>
        <Action busy={busy} className="btn primary">
          发布挑战
        </Action>
      </form>
    </section>
  );
}

export function ReportModal({ post, busy, mutate, onClose, notice }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog ref={ref} aria-label="举报动态" onCancel={onClose}>
      <header className="modal-head">
        <h2>举报动态</h2>
        <button type="button" className="icon-btn" aria-label="关闭" onClick={onClose}>
          <X size={20} />
        </button>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutate(
            `/api/posts/${post.id}/report`,
            { reason: new FormData(e.currentTarget).get('reason') },
            '举报已提交，等待管理员审核',
          );
        }}
      >
        <div className="modal-body">
          <p className="report-snapshot">{post.content}</p>
          <p className="muted">举报不会自动删除动态，由管理员核实后处理。</p>
          <label>
            举报原因
            <textarea
              name="reason"
              minLength={3}
              maxLength={200}
              required
              placeholder="请具体说明，3 至 200 字"
            />
          </label>
          {notice?.type === 'error' && (
            <p role="alert" className="form-error">
              {notice.message}
            </p>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <Action busy={busy} className="btn primary">
            提交举报
          </Action>
        </div>
      </form>
    </dialog>
  );
}

export function ModerationPanel({ api, state, busy, mutate }) {
  const [data, setData] = useState(null),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    api('/api/admin/reports')
      .then((d) => {
        if (active) {
          setData(d);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [state]);
  return (
    <>
      <section className="section-panel growth-panel">
        <div className="section-title">
          <h2>举报审核</h2>
          <span className="muted">举报不会自动删除动态</span>
        </div>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        {!data ? (
          <p className="muted">正在加载…</p>
        ) : !data.reports.length ? (
          <p className="muted">暂无举报。</p>
        ) : (
          data.reports.map((r) => (
            <article className="report-card" key={r.id}>
              <div className="section-title">
                <h3>
                  举报 #{r.id} · 动态 #{r.post_id}
                </h3>
                <span>{reportStatus[r.status]}</span>
              </div>
              <p className="report-snapshot">{r.content_snapshot}</p>
              <p>举报原因：{r.reason}</p>
              <small className="muted">
                举报人：{r.reporter} · {time(r.created)}
              </small>
              {r.status === 'pending' ? (
                <form
                  className="review-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const form = e.currentTarget;
                    const value = Object.fromEntries(new FormData(form));
                    mutate(`/api/admin/reports/${r.id}/review`, value, '举报审核已保存', false);
                  }}
                >
                  <label>
                    处理意见
                    <input
                      name="note"
                      required
                      minLength={2}
                      maxLength={200}
                      placeholder="说明核实情况"
                    />
                  </label>
                  <label>
                    处理结果
                    <select name="action">
                      <option value="dismiss">保留动态，未发现违规</option>
                      <option value="remove">移除不当动态</option>
                    </select>
                  </label>
                  <Action busy={busy} className="btn">
                    确认审核
                  </Action>
                </form>
              ) : (
                <p>
                  审核人：{r.reviewer} · {time(r.reviewed_at)}
                  <br />
                  {r.review_note}
                </p>
              )}
            </article>
          ))
        )}
      </section>
      <section className="section-panel growth-panel">
        <div className="section-title">
          <h2>操作留痕</h2>
          <span className="muted">最近 200 条，完整记录保存在数据库</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>时间（北京时间）</th>
                <th>操作人</th>
                <th>操作</th>
                <th>对象编号</th>
                <th>结果</th>
              </tr>
            </thead>
            <tbody>
              {data?.audit.map((a) => (
                <tr key={a.id}>
                  <td>{time(a.created)}</td>
                  <td>
                    {a.actor_name}（#{a.actor_id}）
                  </td>
                  <td>{actions[a.action] || a.action}</td>
                  <td>#{a.target_id}</td>
                  <td>{resultLabel(a.result)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && !data.audit.length && (
            <p className="muted">暂无操作记录，旧订单不会补造操作时间。</p>
          )}
        </div>
      </section>
    </>
  );
}
