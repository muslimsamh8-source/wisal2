import { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';

const demoPosts = [
  { id: 'demo-1', content: 'أحياناً أجمل اللحظات هي أبسطها… فنجان قهوة وهدوء ☕', created_at: new Date(Date.now()-1000*60*18).toISOString(), profiles: { username: 'daily.mood', display_name: 'مساحة هادئة', avatar_url: null }, likes: [{user_id:'a'},{user_id:'b'},{user_id:'c'}], comments: [{id:'c1',content:'فعلاً 🤍',profiles:{username:'noor'}}], demo: true },
  { id: 'demo-2', content: 'كل خطوة صغيرة تقرّبك من المكان الذي تحلم به. لا تستعجل الطريق. ✨', created_at: new Date(Date.now()-1000*60*90).toISOString(), profiles: { username: 'inspire.me', display_name: 'إلهام اليوم', avatar_url: null }, likes: [{user_id:'a'},{user_id:'b'}], comments: [], demo: true }
];
const stories = [
  {name:'قصتك', initials:'+', own:true}, {name:'نور', initials:'ن', color:'peach'}, {name:'ليان', initials:'ل', color:'blue'}, {name:'عمر', initials:'ع', color:'green'}, {name:'سارة', initials:'س', color:'pink'}, {name:'ياسر', initials:'ي', color:'gold'}
];
const initials = (name='') => name.trim().slice(0,1) || 'و';
const timeAgo = (date) => {
  const mins = Math.max(1, Math.floor((Date.now()-new Date(date).getTime())/60000));
  return mins < 60 ? `منذ ${mins} د` : mins < 1440 ? `منذ ${Math.floor(mins/60)} س` : `منذ ${Math.floor(mins/1440)} يوم`;
};

function Avatar({name, url, size='md', ring=false}) {
  return <span className={`avatar ${size} ${ring?'ring':''}`}>{url ? <img src={url} alt="" /> : initials(name)}</span>;
}

function ReelsView({onMessage, session}) {
 const [items,setItems]=useState([]),[file,setFile]=useState(null),[caption,setCaption]=useState(''),[busy,setBusy]=useState(false),[commentFor,setCommentFor]=useState(null),[comment,setComment]=useState('');
 async function load(){const {data,error}=await supabase.from('reels').select('id,user_id,video_url,caption,created_at,profiles(username),reel_likes(user_id),reel_comments(id,content,profiles(username))').order('created_at',{ascending:false}).limit(40);if(error)onMessage(error.message);else setItems(data||[])}
 useEffect(()=>{load()},[]);
 async function publish(e){e.preventDefault();if(!session?.user){onMessage('سجّل الدخول أولاً.');return}if(!file)return;if(!file.type.startsWith('video/')||file.size>200*1024*1024){onMessage('اختر فيديو صالحاً لا يتجاوز 200 ميغابايت.');return}setBusy(true);try{const ext=(file.name.split('.').pop()||'mp4').replace(/[^a-z0-9]/gi,'');const path=session.user.id+'/'+crypto.randomUUID()+'.'+ext;const {error:u}=await supabase.storage.from('reels').upload(path,file,{contentType:file.type});if(u)throw u;const {data:{publicUrl}}=supabase.storage.from('reels').getPublicUrl(path);const {error}=await supabase.from('reels').insert({user_id:session.user.id,video_url:publicUrl,caption:caption.trim()});if(error){await supabase.storage.from('reels').remove([path]);throw error}setFile(null);setCaption('');await load();onMessage('تم نشر الفيديو.')}catch(e){onMessage('تعذر الرفع: '+e.message)}finally{setBusy(false)}}
 async function like(r){if(!session?.user){onMessage('سجّل الدخول للإعجاب.');return}const has=r.reel_likes?.some(x=>x.user_id===session.user.id);const {error}=has?await supabase.from('reel_likes').delete().eq('reel_id',r.id).eq('user_id',session.user.id):await supabase.from('reel_likes').insert({reel_id:r.id,user_id:session.user.id});if(error)onMessage(error.message);else{if(!has&&r.user_id!==session.user.id)await supabase.from('notifications').insert({user_id:r.user_id,actor_id:session.user.id,type:'reel_like',reel_id:r.id});load()}}
 async function commentOn(r){if(!session?.user){onMessage('سجّل الدخول للتعليق.');return}if(!comment.trim())return;const {error}=await supabase.from('reel_comments').insert({reel_id:r.id,user_id:session.user.id,content:comment.trim()});if(error)onMessage(error.message);else{if(r.user_id!==session.user.id)await supabase.from('notifications').insert({user_id:r.user_id,actor_id:session.user.id,type:'reel_comment',reel_id:r.id});setComment('');setCommentFor(null);load()}}
 return <section className="reels-page"><div className="reels-heading"><div><span className="eyebrow">اكتشف الفيديوهات القصيرة</span><h2>Reels ✦</h2></div></div><form className="reel-upload" onSubmit={publish}><strong>انشر فيديو قصيراً</strong><input type="file" accept="video/mp4,video/webm,video/quicktime" onChange={e=>setFile(e.target.files?.[0]||null)}/><input value={caption} onChange={e=>setCaption(e.target.value)} placeholder="وصف الفيديو"/><button className="btn btn-primary" disabled={busy||!file}>{busy?'جارٍ الرفع…':'رفع ونشر'}</button><small>MP4 / WebM / MOV — حتى 200 ميغابايت</small></form><div className="reels-feed">{items.map(r=><article className="reel-card" key={r.id}><video src={r.video_url} controls playsInline preload="metadata"/><div className="reel-shade"/><div className="reel-caption"><b>@{r.profiles?.username||'عضو وِصال'}</b><p>{r.caption}</p></div><div className="reel-actions"><button className="reel-action" onClick={()=>like(r)}><Icon name="heart"/><small>{r.reel_likes?.length||0}</small></button><button className="reel-action" onClick={()=>setCommentFor(commentFor===r.id?null:r.id)}><Icon name="comment"/><small>{r.reel_comments?.length||0}</small></button></div>{commentFor===r.id&&<div className="reel-comment-note">{(r.reel_comments||[]).map(x=><p key={x.id}>@{x.profiles?.username}: {x.content}</p>)}<div className="comment-input"><input value={comment} onChange={e=>setComment(e.target.value)} placeholder="تعليق…"/><button type="button" onClick={()=>commentOn(r)}>إرسال</button></div></div>}</article>)}</div>{!items.length&&<p className="empty-state">لا توجد فيديوهات بعد. ابدأ بالنشر!</p>}</section>;
}
function Icon({name}) {
  const paths = {
    home:<><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></>,
    search:<><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></>,
    heart:<path d="M20.8 8.8c0 5.2-8.8 11-8.8 11s-8.8-5.8-8.8-11A4.8 4.8 0 0 1 12 6.4a4.8 4.8 0 0 1 8.8 2.4Z"/>,
    comment:<path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.5-3A7.5 7.5 0 1 1 20 11.5Z"/>,
    plus:<><path d="M12 5v14M5 12h14"/></>,
    send:<><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></>,
    bookmark:<path d="M6 3h12v18l-6-4-6 4z"/>,
    user:<><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
    reels:<><rect x="3" y="3" width="18" height="18" rx="4"/><path d="m10 8 6 4-6 4z"/></>,
    grid:<><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></>,
    more:<><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
    logout:<><path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7"/></>,
    close:<><path d="m18 6-12 12M6 6l12 12"/></>
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]||paths.home}</svg>;
}

export default function App() {
  const [session,setSession] = useState(null);
  const [profile,setProfile] = useState(null);
  const [posts,setPosts] = useState([]);
  const [loading,setLoading] = useState(true);
  const [authOpen,setAuthOpen] = useState(false);
  const [authMode,setAuthMode] = useState('login');
  const [email,setEmail] = useState('');
  const [password,setPassword] = useState('');
  const [username,setUsername] = useState('');
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const [composer,setComposer] = useState('');
  const [posting,setPosting] = useState(false);
  const [activeNav,setActiveNav] = useState('home');
  const [liked,setLiked] = useState({});
  const [commentText,setCommentText] = useState({});
  const [openComments,setOpenComments] = useState(null);

  useEffect(() => {
    supabase.auth.getSession().then(({data})=>setSession(data.session));
    const {data:{subscription}} = supabase.auth.onAuthStateChange((_event,next)=>setSession(next));
    return ()=>subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session?.user) { setProfile(null); return; }
    let alive=true;
    supabase.from('profiles').select('*').eq('id',session.user.id).maybeSingle()
      .then(({data})=>{if(alive)setProfile(data)});
    return ()=>{alive=false};
  },[session]);

  useEffect(() => { loadPosts(); },[session]);

  async function loadPosts() {
    setLoading(true);
    const {data,error} = await supabase.from('posts')
      .select('id,user_id,content,media_url,media_type,created_at,profiles(username,display_name,avatar_url),likes(user_id),comments(id,content,created_at,profiles(username))')
      .order('created_at',{ascending:false}).limit(30);
    if (!error && data) setPosts(data.length ? data : demoPosts);
    else setPosts(demoPosts);
    setLoading(false);
  }

  async function handleAuth(e) {
    e.preventDefault(); setBusy(true); setMessage('');
    try {
      if (authMode==='signup') {
        const {data,error} = await supabase.auth.signUp({email,password,options:{data:{username:username.trim()}}});
        if(error) throw error;
        if(data.session) setMessage('تم إنشاء الحساب بنجاح.');
        else setMessage('تم إرسال رسالة تأكيد إلى بريدك الإلكتروني. افتحها ثم سجّل الدخول.');
      } else {
        const {error} = await supabase.auth.signInWithPassword({email,password});
        if(error) throw error;
        setAuthOpen(false); setPassword('');
      }
    } catch(err) { setMessage(err.message || 'تعذّر إكمال العملية. حاول مرة أخرى.'); }
    finally { setBusy(false); }
  }

  async function createPost(e) {
    e.preventDefault();
    if(!session?.user){setAuthOpen(true);return}
    if(!composer.trim()) return;
    setPosting(true);
    const {error} = await supabase.from('posts').insert({user_id:session.user.id,content:composer.trim()});
    if(error) setMessage(error.message);
    else {setComposer(''); await loadPosts();}
    setPosting(false);
  }

  async function toggleLike(post) {
    if(post.demo || !session?.user){setAuthOpen(true);return}
    const already = post.likes?.some(l=>l.user_id===session.user.id);
    setLiked(v=>({...v,[post.id]:!already}));
    const result = already
      ? await supabase.from('likes').delete().eq('post_id',post.id).eq('user_id',session.user.id)
      : await supabase.from('likes').insert({post_id:post.id,user_id:session.user.id});
    if(result.error){setLiked(v=>({...v,[post.id]:already}));setMessage(result.error.message)}
    else loadPosts();
  }

  async function addComment(post) {
    if(!session?.user){setAuthOpen(true);return}
    const value=(commentText[post.id]||'').trim();
    if(!value || post.demo) return;
    const {error}=await supabase.from('comments').insert({post_id:post.id,user_id:session.user.id,content:value});
    if(error) setMessage(error.message);
    else {setCommentText(v=>({...v,[post.id]:''}));loadPosts();}
  }

  const displayName = profile?.display_name || profile?.username || session?.user?.email?.split('@')[0] || 'ضيف';
  const postList = useMemo(()=>posts,[posts]);

  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#" onClick={()=>setActiveNav('home')}><span className="brand-mark">و</span><span>وِصال</span></a>
      <div className="top-search"><Icon name="search"/><input placeholder="ابحث في وِصال..." aria-label="بحث"/></div>
      <div className="top-actions">
        {session ? <button className="profile-chip" onClick={()=>setActiveNav('profile')}><Avatar name={displayName} url={profile?.avatar_url}/><span>{displayName}</span></button> : <button className="btn btn-primary" onClick={()=>{setAuthMode('login');setAuthOpen(true)}}>تسجيل الدخول</button>}
      </div>
    </header>

    <div className="layout">
      <aside className="sidebar">
        <nav>
          {[['home','الرئيسية'],['reels','Reels'],['search','استكشف'],['send','الرسائل'],['heart','الإشعارات'],['user','الملف الشخصي']].map(([id,label])=><button key={id} className={activeNav===id?'nav-item active':'nav-item'} onClick={()=>{setActiveNav(id);if(id==='profile'&&!session)setAuthOpen(true)}}><Icon name={id}/><span>{label}</span>{id==='heart'&&<i className="nav-dot"/>}</button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note"><span className="note-spark">✦</span><strong>مساحتك، حكايتك</strong><p>شارك لحظاتك وابقَ قريباً ممن تحب.</p></div>
          {session && <button className="nav-item muted" onClick={()=>supabase.auth.signOut()}><Icon name="logout"/><span>تسجيل الخروج</span></button>}
        </div>
      </aside>

      <main className="feed-column">
        <section className="welcome-row"><div><span className="eyebrow">مساحة تجمعنا</span><h1>أهلاً بك في وِصال <span>✦</span></h1><p>شارك لحظتك، واكتشف حكايات الآخرين.</p></div><div className="welcome-orb">و</div></section>

        {activeNav==='reels' ? <ReelsView onMessage={setMessage}/> : <><section className="stories-card">
          <div className="section-heading"><h2>القصص</h2><button onClick={()=>setMessage('ميزة القصص قيد التجهيز.')}>عرض الكل</button></div>
          <div className="stories-list">{stories.map((s,i)=><button key={s.name} className="story" onClick={()=>s.own?(!session?setAuthOpen(true):setMessage('إضافة القصص ستكون متاحة قريباً.')):setMessage('القصص ستكون متاحة قريباً.')}><span className={`story-ring ${s.color||''} ${s.own?'own':''}`}><span>{s.initials}</span></span><small>{s.name}</small></button>)}</div>
        </section>

        <section className="composer-card">
          <div className="composer-top"><Avatar name={displayName} url={profile?.avatar_url} size="lg"/><textarea value={composer} onChange={e=>setComposer(e.target.value)} placeholder={session?'ما الذي يدور في بالك؟':'شارك أفكارك مع مجتمع وِصال…'} rows="2"/></div>
          <div className="composer-bottom"><span className="composer-hint">كن قريباً، وشارك بلطف 🤍</span><button className="btn btn-primary" disabled={posting||!composer.trim()} onClick={createPost}>{posting?'جارٍ النشر…':<><Icon name="send"/> نشر</>}</button></div>
        </section>

        <div className="feed-title"><h2>آخر المنشورات</h2><span>الأحدث من المجتمع</span></div>
        {loading ? <div className="loading-card"><span className="spinner"/> جارٍ تحميل المنشورات…</div> : postList.map(post=>{
          const author=post.profiles?.display_name||post.profiles?.username||'عضو وِصال';
          const isLiked=liked[post.id] ?? post.likes?.some(l=>l.user_id===session?.user?.id);
          return <article className="post-card" key={post.id}>
            <div className="post-head"><div className="author"><Avatar name={author} url={post.profiles?.avatar_url}/><div><strong>{author}</strong><small>@{post.profiles?.username||'wisal_member'} · {timeAgo(post.created_at)}</small></div></div><button className="icon-button" aria-label="المزيد" onClick={()=>setMessage('خيارات المنشور ستتوفر قريباً.')}><Icon name="more"/></button></div>
            <p className="post-content">{post.content}</p>
            {post.media_url&&<img className="post-media" src={post.media_url} alt="مرفق المنشور"/>}
            <div className="post-stats"><span>{post.likes?.length||0} إعجاب</span><button onClick={()=>setOpenComments(openComments===post.id?null:post.id)}>{post.comments?.length||0} تعليق</button></div>
            <div className="post-actions"><button className={isLiked?'action liked':'action'} onClick={()=>toggleLike(post)}><Icon name="heart"/><span>{isLiked?'أعجبني':'إعجاب'}</span></button><button className="action" onClick={()=>setOpenComments(openComments===post.id?null:post.id)}><Icon name="comment"/><span>تعليق</span></button><button className="action" onClick={()=>setMessage('مشاركة المنشور ستكون متاحة قريباً.')}><Icon name="send"/><span>مشاركة</span></button><button className="action save" onClick={()=>setMessage('تمت إضافة خيار الحفظ إلى قائمة التطوير.')}><Icon name="bookmark"/></button></div>
            {openComments===post.id&&<div className="comments-area">{(post.comments||[]).map(c=><p key={c.id}><b>@{c.profiles?.username||'عضو'}</b> {c.content}</p>)}{!post.demo&&<div className="comment-input"><input value={commentText[post.id]||''} onChange={e=>setCommentText(v=>({...v,[post.id]:e.target.value}))} placeholder="اكتب تعليقاً…"/><button onClick={()=>addComment(post)}>إرسال</button></div>}</div>}
          </article>
        })}</>}
      </main>

      <aside className="right-column">
        <section className="profile-summary"><div className="summary-cover"/><div className="summary-body"><Avatar name={displayName} url={profile?.avatar_url} size="xl"/><strong>{displayName}</strong><span>@{profile?.username||'انضم_إلى_وصال'}</span><div className="summary-stats"><div><b>{posts.filter(p=>!p.demo&&p.user_id===session?.user?.id).length}</b><small>منشوراتي</small></div><div><b>0</b><small>متابعون</small></div><div><b>0</b><small>أتابع</small></div></div><button className="btn btn-outline" onClick={()=>session?setActiveNav('profile'):setAuthOpen(true)}>{session?'عرض الملف الشخصي':'انضم إلى وِصال'}</button></div></section>
        <section className="suggestions"><div className="section-heading"><h2>اقتراحات لك</h2><button onClick={()=>setMessage('سنضيف اقتراحات المتابعة قريباً.')}>عرض الكل</button></div>{['نور أحمد','ليان خالد','عمر سامي'].map((n,i)=><div className="suggestion" key={n}><Avatar name={n} size="sm"/><div><b>{n}</b><small>قد تعرفه</small></div><button onClick={()=>session?setMessage('المتابعة قيد التجهيز.'):setAuthOpen(true)}>متابعة</button></div>)}</section>
        <div className="footer-links">حول وِصال · الخصوصية · المساعدة<br/>© 2026 وِصال</div>
      </aside>
    </div>

    <nav className="mobile-nav">{[['home','الرئيسية'],['reels','Reels'],['plus','نشر'],['heart','الإشعارات'],['user','حسابي']].map(([id,label])=><button key={id} className={activeNav===id?'active':''} onClick={()=>id==='plus'?setAuthOpen(!session):setActiveNav(id)}><Icon name={id}/><small>{label}</small></button>)}</nav>

    {message&&<div className="toast" role="status"><span>{message}</span><button onClick={()=>setMessage('')}><Icon name="close"/></button></div>}

    {authOpen&&<div className="modal-backdrop" onClick={()=>setAuthOpen(false)}><section className="auth-modal instagram-auth" onClick={e=>e.stopPropagation()}><button className="modal-close" aria-label="إغلاق" onClick={()=>setAuthOpen(false)}><Icon name="close"/></button><div className="auth-brand-lockup"><span className="auth-brand-icon">و</span><strong>وِصال</strong></div><h2>{authMode==='login'?'تسجيل الدخول إلى وِصال':'إنشاء حساب جديد'}</h2><p className="auth-subtitle">{authMode==='login'?'تابع أصدقاءك وشارك لحظاتك اليومية.':'انضم إلى مجتمع وِصال وابدأ مشاركة لحظاتك.'}</p><form onSubmit={handleAuth}>{authMode==='signup'&&<label>اسم المستخدم<input required value={username} onChange={e=>setUsername(e.target.value)} placeholder="اسم المستخدم" autoComplete="username"/></label>}<label>البريد الإلكتروني<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="البريد الإلكتروني" autoComplete="email"/></label><label>كلمة المرور<input required minLength="6" type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="كلمة المرور" autoComplete={authMode==='login'?'current-password':'new-password'}/></label><button className="btn btn-primary full auth-submit" disabled={busy}>{busy?'جارٍ المتابعة…':authMode==='login'?'تسجيل الدخول':'إنشاء حساب'}</button></form>{message&&<p className="auth-message">{message}</p>}<div className="auth-divider"><span>أو</span></div><div className="auth-switch">{authMode==='login'?'ليس لديك حساب؟':'لديك حساب بالفعل؟'} <button onClick={()=>{setAuthMode(authMode==='login'?'signup':'login');setMessage('')}}>{authMode==='login'?'إنشاء حساب جديد':'تسجيل الدخول'}</button></div><p className="auth-terms">بمتابعتك، أنت تنضم إلى مجتمع وِصال.</p></section></div>}
  </div>;
}