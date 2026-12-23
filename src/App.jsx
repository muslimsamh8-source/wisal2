import { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';

const initials = (name='') => name.trim().slice(0,1) || 'و';
const timeAgo = (date) => {
  const mins = Math.max(1, Math.floor((Date.now()-new Date(date).getTime())/60000));
  return mins < 60 ? `منذ ${mins} د` : mins < 1440 ? `منذ ${Math.floor(mins/60)} س` : `منذ ${Math.floor(mins/1440)} يوم`;
};

function Avatar({name, url, size='md', ring=false}) {
  return <span className={`avatar ${size} ${ring?'ring':''}`}>{url ? <img src={url} alt="" /> : initials(name)}</span>;
}

function ReelsView({session,onMessage,onRequireAuth}) {
  const [reels,setReels] = useState([]);
  const [loading,setLoading] = useState(true);
  const [uploading,setUploading] = useState(false);
  const [caption,setCaption] = useState('');
  const [videoFile,setVideoFile] = useState(null);
  const [commentText,setCommentText] = useState({});
  const [openComments,setOpenComments] = useState(null);
  const [busyLike,setBusyLike] = useState({});

  async function loadReels() {
    setLoading(true);
    const {data,error} = await supabase.from('reels')
      .select('id,user_id,video_url,caption,created_at,profiles!reels_user_id_fkey(username,display_name,avatar_url),reel_likes(user_id),reel_comments(id,content,created_at,profiles!reel_comments_user_id_fkey(username))')
      .order('created_at',{ascending:false}).limit(30);
    if(error) onMessage('تعذّر تحميل الريلز: '+error.message);
    setReels(data||[]);
    setLoading(false);
  }

  useEffect(()=>{loadReels();},[]);

  async function publishReel(e) {
    e.preventDefault();
    if(!session?.user){onRequireAuth();return;}
    if(!videoFile){onMessage('اختر فيديو أولاً.');return;}
    if(!['video/mp4','video/webm','video/quicktime'].includes(videoFile.type)){onMessage('الصيغ المدعومة: MP4 وWebM وMOV.');return;}
    if(videoFile.size>200*1024*1024){onMessage('حجم الفيديو أكبر من الحد المسموح (200 ميغابايت).');return;}
    setUploading(true);
    const safeName=videoFile.name.replace(/[^a-zA-Z0-9._-]/g,'_');
    const path=session.user.id+'/'+Date.now()+'-'+safeName;
    try {
      const {error:uploadError}=await supabase.storage.from('reels').upload(path,videoFile,{contentType:videoFile.type,upsert:false});
      if(uploadError) throw uploadError;
      const {data:{publicUrl}}=supabase.storage.from('reels').getPublicUrl(path);
      const {error:insertError}=await supabase.from('reels').insert({user_id:session.user.id,video_url:publicUrl,caption:caption.trim()});
      if(insertError){await supabase.storage.from('reels').remove([path]);throw insertError;}
      setCaption('');setVideoFile(null);
      const input=document.getElementById('wisal-reel-file');if(input)input.value='';
      onMessage('تم نشر الريلز بنجاح.');
      await loadReels();
    } catch(error) { onMessage('لم نتمكن من نشر الفيديو: '+(error.message||'خطأ غير معروف')); }
    finally {setUploading(false);}
  }

  async function toggleReelLike(reel) {
    if(!session?.user){onRequireAuth();return;}
    const liked=reel.reel_likes?.some(item=>item.user_id===session.user.id);
    setBusyLike(v=>({...v,[reel.id]:true}));
    const result=liked
      ? await supabase.from('reel_likes').delete().eq('reel_id',reel.id).eq('user_id',session.user.id)
      : await supabase.from('reel_likes').insert({reel_id:reel.id,user_id:session.user.id});
    setBusyLike(v=>({...v,[reel.id]:false}));
    if(result.error) onMessage('تعذّر تحديث الإعجاب: '+result.error.message);
    else await loadReels();
  }

  async function addReelComment(reel) {
    if(!session?.user){onRequireAuth();return;}
    const content=(commentText[reel.id]||'').trim();
    if(!content)return;
    const {error}=await supabase.from('reel_comments').insert({reel_id:reel.id,user_id:session.user.id,content});
    if(error) onMessage('تعذّر إرسال التعليق: '+error.message);
    else {setCommentText(v=>({...v,[reel.id]:''}));await loadReels();}
  }

  return <section className="reels-page">
    <div className="reels-heading"><div><span className="eyebrow">فيديوهات المجتمع</span><h2>Reels <span>✦</span></h2></div><span className="demo-pill">ريلز حقيقية</span></div>
    {session?.user&&<form className="reel-upload-card" onSubmit={publishReel}>
      <strong>انشر فيديو قصيراً</strong>
      <input id="wisal-reel-file" type="file" accept="video/mp4,video/webm,video/quicktime" onChange={e=>setVideoFile(e.target.files?.[0]||null)}/>
      <input value={caption} onChange={e=>setCaption(e.target.value)} placeholder="اكتب وصفاً للفيديو (اختياري)" maxLength="500"/>
      <button className="btn btn-primary" disabled={uploading||!videoFile}>{uploading?'جارٍ رفع الفيديو…':'نشر الريلز'}</button>
      <small>MP4 أو WebM أو MOV · حتى 200 ميغابايت</small>
    </form>}
    {loading?<div className="loading-card"><span className="spinner"/> جارٍ تحميل الريلز…</div>:reels.length===0?<div className="empty-state"><strong>لا توجد فيديوهات بعد</strong><p>كن أول من يشارك فيديو قصيراً في وِصال.</p>{!session?.user&&<button className="btn btn-primary" onClick={onRequireAuth}>سجّل الدخول للمشاركة</button>}</div>:<div className="reels-feed">{reels.map(reel=>{
      const author=reel.profiles?.display_name||reel.profiles?.username||'عضو وِصال';
      const liked=reel.reel_likes?.some(item=>item.user_id===session?.user?.id);
      return <article className="reel-card" key={reel.id}>
        <video src={reel.video_url} controls playsInline preload="metadata" aria-label="فيديو من مجتمع وِصال"/>
        <div className="reel-shade"/>
        <div className="reel-caption"><b>@{reel.profiles?.username||'wisal_member'}</b><p>{reel.caption||' '}</p><small>{timeAgo(reel.created_at)}</small></div>
        <div className="reel-actions">
          <button className={liked?'reel-action selected':'reel-action'} disabled={busyLike[reel.id]} onClick={()=>toggleReelLike(reel)}><Icon name="heart"/><small>{reel.reel_likes?.length||0}</small></button>
          <button className="reel-action" onClick={()=>setOpenComments(openComments===reel.id?null:reel.id)}><Icon name="comment"/><small>{reel.reel_comments?.length||0}</small></button>
          <button className="reel-action" onClick={async()=>{try{await navigator.clipboard.writeText(reel.video_url);onMessage('تم نسخ رابط الفيديو.')}catch{onMessage('تعذّر نسخ الرابط على هذا المتصفح.')}}}><Icon name="send"/><small>نسخ الرابط</small></button>
        </div>
        {openComments===reel.id&&<div className="reel-comments-panel">
          {(reel.reel_comments||[]).map(comment=><p key={comment.id}><b>@{comment.profiles?.username||'عضو'}</b> {comment.content}</p>)}
          <div className="comment-input"><input value={commentText[reel.id]||''} onChange={e=>setCommentText(v=>({...v,[reel.id]:e.target.value}))} placeholder="اكتب تعليقاً…"/><button onClick={()=>addReelComment(reel)}>إرسال</button></div>
        </div>}
      </article>;
    })}</div>}
  </section>;
}

function ExploreView({people,term,setTerm,onFollow,onChat}) {
 return <section className="page-panel"><h2>استكشف المجتمع</h2><input className="page-search" value={term} onChange={e=>setTerm(e.target.value)} placeholder="ابحث عن شخص…"/>{people.filter(p=>(p.username||'').toLowerCase().includes(term.toLowerCase())||(p.display_name||'').toLowerCase().includes(term.toLowerCase())).map(p=><div className="person-row" key={p.id}><Avatar name={p.display_name||p.username} url={p.avatar_url}/><div><b>{p.display_name||p.username}</b><small>@{p.username}</small></div><button onClick={()=>onFollow(p)}>{p.followed?'إلغاء المتابعة':'متابعة'}</button><button onClick={()=>onChat(p)}>رسالة</button></div>)}</section>;
}
function NotificationsView({items}) {
 const labels={like:'أعجب بمنشورك',comment:'علّق على منشورك',follow:'بدأ بمتابعتك',reel_like:'أعجب بفيديوك',reel_comment:'علّق على فيديوك'};
 return <section className="page-panel"><h2>الإشعارات</h2>{items.map(n=><div className="notification-row" key={n.id}><Avatar name={n.actor?.display_name||n.actor?.username}/><div><b>{n.actor?.display_name||n.actor?.username||'عضو'}</b> {labels[n.type]||'تفاعل معك'}<small>{timeAgo(n.created_at)}</small></div></div>)}{!items.length&&<p className="empty-state">لا توجد إشعارات حتى الآن.</p>}</section>;
}
function MessagesView({people,conversations,selected,items,draft,setDraft,onSelect,onSend,me}) {
 return <section className="page-panel"><h2>الرسائل</h2>{selected?<><button className="back-link" onClick={()=>onSelect(null)}>← المحادثات</button><h3>{selected.name}</h3><div className="chat-messages">{items.map(m=><div key={m.id} className={m.sender_id===me?'chat-bubble mine':'chat-bubble'}>{m.content}</div>)}</div><form className="chat-compose" onSubmit={onSend}><input value={draft} onChange={e=>setDraft(e.target.value)} placeholder="اكتب رسالة…"/><button className="btn btn-primary">إرسال</button></form></>:<><h3>محادثاتك</h3>{conversations.map(c=><button className="person-row" key={c.id} onClick={()=>onSelect(c.contact)}>{c.contact?.display_name||c.contact?.username||'محادثة'}</button>)}<h3>ابدأ محادثة جديدة</h3>{people.map(p=><button className="person-row" key={p.id} onClick={()=>onSelect(p)}>{p.display_name||p.username}</button>)}</>}</section>;
}
function ProfileView({draft,setDraft,onSave,busy,email}) {
 return <section className="page-panel"><h2>الملف الشخصي</h2><form className="profile-form" onSubmit={onSave}><label>اسم العرض<input value={draft.display_name} onChange={e=>setDraft(v=>({...v,display_name:e.target.value}))}/></label><label>اسم المستخدم<input value={draft.username} onChange={e=>setDraft(v=>({...v,username:e.target.value}))}/></label><label>نبذة عنك<textarea value={draft.bio} onChange={e=>setDraft(v=>({...v,bio:e.target.value}))}/></label><p>{email}</p><button className="btn btn-primary" disabled={busy}>{busy?'جارٍ الحفظ…':'حفظ التغييرات'}</button></form></section>;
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
  const [people,setPeople]=useState([]);
  const [searchTerm,setSearchTerm]=useState('');
  const [notifications,setNotifications]=useState([]);
  const [conversations,setConversations]=useState([]);
  const [selectedChat,setSelectedChat]=useState(null);
  const [chatMessages,setChatMessages]=useState([]);
  const [chatDraft,setChatDraft]=useState('');
  const [profileDraft,setProfileDraft]=useState({username:'',display_name:'',bio:''});
  const [savingProfile,setSavingProfile]=useState(false);
  const [followStats,setFollowStats]=useState({followers:0,following:0});
  const [savedPostIds,setSavedPostIds]=useState([]);
  const [savedPosts,setSavedPosts]=useState([]);
  const [stories,setStories]=useState([]);
  const [storyFile,setStoryFile]=useState(null);
  const [storyCaption,setStoryCaption]=useState('');
  const [selectedStory,setSelectedStory]=useState(null);
  const [storyBusy,setStoryBusy]=useState(false);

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
  useEffect(()=>{if(profile)setProfileDraft({username:profile.username||'',display_name:profile.display_name||'',bio:profile.bio||''})},[profile]);
  useEffect(()=>{if(activeNav==='home')loadPeople();if(!session?.user)return;if(activeNav==='heart')loadNotifications();if(activeNav==='send'){loadConversations();loadPeople()}},[activeNav,session]);
  useEffect(()=>{if(session?.user?.id){loadFollowStats();loadSavedPosts();}else{setFollowStats({followers:0,following:0});setSavedPostIds([]);setSavedPosts([])}},[session?.user?.id]);
  useEffect(()=>{if(activeNav==='saved'&&session?.user?.id)loadSavedPosts();},[activeNav,session?.user?.id]);
  useEffect(()=>{if(!session?.user?.id)return;const channel=supabase.channel('notifications-'+session.user.id).on('postgres_changes',{event:'INSERT',schema:'public',table:'notifications',filter:'user_id=eq.'+session.user.id},()=>{loadNotifications()}).subscribe();return()=>{supabase.removeChannel(channel)}},[session?.user?.id]);
  useEffect(()=>{loadStories();},[]);
  useEffect(()=>{if(activeNav==='search')loadPeople(searchTerm);},[searchTerm,activeNav]);
  useEffect(()=>{if(!selectedChat?.conversation_id)return;const channel=supabase.channel('chat-'+selectedChat.conversation_id).on('postgres_changes',{event:'INSERT',schema:'public',table:'messages',filter:'conversation_id=eq.'+selectedChat.conversation_id},payload=>{setChatMessages(current=>current.some(m=>m.id===payload.new.id)?current:[...current,payload.new])}).subscribe();return()=>{supabase.removeChannel(channel)}},[selectedChat?.conversation_id]);
  async function loadFollowStats(){if(!session?.user?.id)return;const uid=session.user.id;const [followers,following]=await Promise.all([supabase.from('follows').select('*',{count:'exact',head:true}).eq('following_id',uid),supabase.from('follows').select('*',{count:'exact',head:true}).eq('follower_id',uid)]);if(followers.error||following.error){setMessage('تعذّر تحميل أعداد المتابعة.');return}setFollowStats({followers:followers.count||0,following:following.count||0})}
  async function loadPeople(term=''){const uid=session?.user?.id;let q=supabase.from('profiles').select('id,username,display_name,avatar_url').order('created_at',{ascending:false}).limit(50);if(uid)q=q.neq('id',uid);const value=term.trim();if(value)q=q.or('username.ilike.%'+value+'%,display_name.ilike.%'+value+'%');const {data,error}=await q;if(error){setMessage('تعذّر البحث: '+error.message);return}const {data:f}=uid?await supabase.from('follows').select('following_id').eq('follower_id',uid):{data:[]};const ids=new Set((f||[]).map(x=>x.following_id));setPeople((data||[]).map(p=>({...p,followed:ids.has(p.id)})))}
  async function loadSavedPosts(){if(!session?.user?.id)return;const {data:rows,error}=await supabase.from('saved_posts').select('post_id').eq('user_id',session.user.id).order('created_at',{ascending:false});if(error){setMessage('تعذّر تحميل المحفوظات: '+error.message);return}const ids=(rows||[]).map(x=>x.post_id);setSavedPostIds(ids);if(!ids.length){setSavedPosts([]);return}const {data,error:postsError}=await supabase.from('posts').select('id,user_id,content,media_url,media_type,created_at,profiles!posts_user_id_fkey(username,display_name,avatar_url),likes(user_id),comments(id,content,created_at,profiles!comments_user_id_fkey(username))').in('id',ids);if(postsError){setMessage(postsError.message);return}setSavedPosts((data||[]).sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id)))}
  async function toggleSavePost(post){if(!session?.user){setAuthMode('login');setAuthOpen(true);return}const saved=savedPostIds.includes(post.id);const result=saved?await supabase.from('saved_posts').delete().eq('user_id',session.user.id).eq('post_id',post.id):await supabase.from('saved_posts').insert({user_id:session.user.id,post_id:post.id});if(result.error){setMessage('تعذّر '+(saved?'إلغاء الحفظ: ':'حفظ المنشور: ')+result.error.message);return}setSavedPostIds(ids=>saved?ids.filter(id=>id!==post.id):[post.id,...ids]);if(activeNav==='saved')await loadSavedPosts();setMessage(saved?'تم إلغاء حفظ المنشور.':'تم حفظ المنشور في قائمتك.')}
  async function loadStories(){const {data,error}=await supabase.from('stories').select('id,user_id,media_url,media_type,caption,created_at,expires_at,profiles!stories_user_id_fkey(username,display_name,avatar_url)').gt('expires_at',new Date().toISOString()).order('created_at',{ascending:false}).limit(100);if(error){setMessage('تعذّر تحميل القصص: '+error.message);return}setStories(data||[])}
  async function publishStory(e){e.preventDefault();if(!session?.user){setAuthMode('login');setAuthOpen(true);return}if(!storyFile){setMessage('اختر صورة أو فيديو للقصة.');return}if(!['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime'].includes(storyFile.type)){setMessage('صيغة الملف غير مدعومة.');return}if(storyFile.size>50*1024*1024){setMessage('حجم القصة يتجاوز 50 ميغابايت.');return}setStoryBusy(true);const path=session.user.id+'/'+Date.now()+'-'+storyFile.name.replace(/[^a-zA-Z0-9._-]/g,'_');try{const {error:upErr}=await supabase.storage.from('stories').upload(path,storyFile,{contentType:storyFile.type});if(upErr)throw upErr;const {data:{publicUrl}}=supabase.storage.from('stories').getPublicUrl(path);const media_type=storyFile.type.startsWith('video/')?'video':'image';const {error:dbErr}=await supabase.from('stories').insert({user_id:session.user.id,media_url:publicUrl,media_type,caption:storyCaption.trim()});if(dbErr){await supabase.storage.from('stories').remove([path]);throw dbErr}setStoryFile(null);setStoryCaption('');const input=document.getElementById('wisal-story-file');if(input)input.value='';await loadStories();setMessage('تم نشر قصتك لمدة 24 ساعة.')}catch(err){setMessage('تعذّر نشر القصة: '+(err.message||'خطأ غير معروف'))}finally{setStoryBusy(false)}}
  async function sharePost(post){const url=window.location.origin+window.location.pathname+'#post-'+post.id;try{if(navigator.share)await navigator.share({title:'منشور من وِصال',text:post.content||'شاهد هذا المنشور على وِصال',url});else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url);setMessage('تم نسخ رابط المنشور لمشاركته.')}else setMessage('المشاركة غير مدعومة في هذا المتصفح.')}catch(err){if(err.name!=='AbortError')setMessage('تعذّرت مشاركة المنشور.')}}
  async function loadNotifications(){const {data,error}=await supabase.from('notifications').select('id,type,created_at,actor:profiles!notifications_actor_id_fkey(username,display_name)').order('created_at',{ascending:false}).limit(50);if(error)setMessage(error.message);else setNotifications(data||[])}
  async function loadConversations(){const {data,error}=await supabase.from('conversations').select('id,user_one,user_two').or('user_one.eq.'+session.user.id+',user_two.eq.'+session.user.id);if(error){setMessage(error.message);return}const rows=data||[],ids=rows.map(x=>x.user_one===session.user.id?x.user_two:x.user_one);const {data:ps}=ids.length?await supabase.from('profiles').select('id,username,display_name').in('id',ids):{data:[]};setConversations(rows.map(x=>({...x,contact:(ps||[]).find(p=>p.id===(x.user_one===session.user.id?x.user_two:x.user_one))})))}
  async function openChat(p){if(!p){setSelectedChat(null);setChatMessages([]);return}if(!session?.user){setAuthMode('login');setAuthOpen(true);return}let conv=conversations.find(x=>x.contact?.id===p.id);if(!conv){const {data,error}=await supabase.from('conversations').insert({user_one:session.user.id,user_two:p.id}).select().single();if(error){setMessage(error.message);return}conv=data}setSelectedChat({...p,conversation_id:conv.id,name:p.display_name||p.username});const {data,error}=await supabase.from('messages').select('id,sender_id,content').eq('conversation_id',conv.id).order('created_at');if(error)setMessage(error.message);else setChatMessages(data||[]);loadConversations()}
  async function sendChat(e){e.preventDefault();const content=chatDraft.trim();if(!content||!selectedChat||!session?.user)return;const {data,error}=await supabase.from('messages').insert({conversation_id:selectedChat.conversation_id,sender_id:session.user.id,content}).select('id,sender_id,content,created_at').single();if(error)setMessage(error.message);else{setChatDraft('');setChatMessages(current=>current.some(m=>m.id===data.id)?current:[...current,data])}}
  async function followPerson(p){if(!session?.user){setAuthMode('login');setAuthOpen(true);return}if(!p?.id||p.id===session.user.id)return;const wasFollowing=!!p.followed;const {error}=wasFollowing?await supabase.from('follows').delete().eq('follower_id',session.user.id).eq('following_id',p.id):await supabase.from('follows').insert({follower_id:session.user.id,following_id:p.id});if(error){setMessage('تعذّر تحديث المتابعة: '+error.message);return}setPeople(v=>v.map(x=>x.id===p.id?{...x,followed:!wasFollowing}:x));await loadFollowStats();if(!wasFollowing&&p.id!==session.user.id){const {error:noticeError}=await supabase.from('notifications').insert({user_id:p.id,actor_id:session.user.id,type:'follow'});if(noticeError)setMessage('تمت المتابعة، لكن تعذّر إرسال الإشعار.')}}
  async function saveProfile(e){e.preventDefault();setSavingProfile(true);const {error}=await supabase.from('profiles').update({username:profileDraft.username.trim(),display_name:profileDraft.display_name.trim(),bio:profileDraft.bio.trim(),updated_at:new Date().toISOString()}).eq('id',session.user.id);if(error)setMessage(error.message);else{const {data}=await supabase.from('profiles').select('*').eq('id',session.user.id).single();setProfile(data);setMessage('تم حفظ الملف الشخصي.')}setSavingProfile(false)}

  async function loadPosts() {
    setLoading(true);
    const {data,error} = await supabase.from('posts')
      .select('id,user_id,content,media_url,media_type,created_at,profiles!posts_user_id_fkey(username,display_name,avatar_url),likes(user_id),comments(id,content,created_at,profiles!comments_user_id_fkey(username))')
      .order('created_at',{ascending:false}).limit(30);
    if (error) { setPosts([]); setMessage('تعذّر تحميل المنشورات: '+error.message); }
    else setPosts(data||[]);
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
    if(!session?.user){setAuthOpen(true);return}
    const already = post.likes?.some(l=>l.user_id===session.user.id);
    setLiked(v=>({...v,[post.id]:!already}));
    const result = already
      ? await supabase.from('likes').delete().eq('post_id',post.id).eq('user_id',session.user.id)
      : await supabase.from('likes').insert({post_id:post.id,user_id:session.user.id});
    if(result.error){setLiked(v=>({...v,[post.id]:already}));setMessage(result.error.message)}
    else {if(!already&&post.user_id!==session.user.id)await supabase.from('notifications').insert({user_id:post.user_id,actor_id:session.user.id,type:'like',post_id:post.id});loadPosts();}
  }

  async function addComment(post) {
    if(!session?.user){setAuthOpen(true);return}
    const value=(commentText[post.id]||'').trim();
    if(!value) return;
    const {error}=await supabase.from('comments').insert({post_id:post.id,user_id:session.user.id,content:value});
    if(error) setMessage(error.message);
    else {if(post.user_id!==session.user.id)await supabase.from('notifications').insert({user_id:post.user_id,actor_id:session.user.id,type:'comment',post_id:post.id});setCommentText(v=>({...v,[post.id]:''}));loadPosts();}
  }

  const displayName = profile?.display_name || profile?.username || session?.user?.email?.split('@')[0] || 'ضيف';
  const postList = useMemo(()=>posts,[posts]);

  return <div className="app-shell">
    <header className="topbar">
      <a className="brand" href="#" onClick={()=>setActiveNav('home')}><span className="brand-mark">و</span><span>وِصال</span></a>
      <form className="top-search" role="search" onSubmit={e=>{e.preventDefault();setActiveNav("search")}}><Icon name="search"/><input value={searchTerm} onChange={e=>setSearchTerm(e.target.value)} placeholder="ابحث في وِصال..." aria-label="بحث"/><button type="submit" aria-label="تنفيذ البحث">بحث</button></form>
      <div className="top-actions">
        {session ? <button className="profile-chip" onClick={()=>setActiveNav('user')}><Avatar name={displayName} url={profile?.avatar_url}/><span>{displayName}</span></button> : <button className="btn btn-primary" onClick={()=>{setAuthMode('login');setAuthOpen(true)}}>تسجيل الدخول</button>}
      </div>
    </header>

    <div className="layout">
      <aside className="sidebar">
        <nav>
          {[['home','الرئيسية'],['reels','Reels'],['search','استكشف'],['send','الرسائل'],['heart','الإشعارات'],['saved','المحفوظات'],['profile','الملف الشخصي']].map(([id,label])=><button key={id} className={activeNav===id?'nav-item active':'nav-item'} onClick={()=>{if((id==='profile'||id==='user'||id==='send'||id==='heart'||id==='saved')&&!session){setAuthMode('login');setAuthOpen(true);return}setActiveNav(id==='profile'?'user':id)}}><Icon name={id==='profile'?'user':id}/><span>{label}</span>{id==='heart'&&<i className="nav-dot"/>}</button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note"><span className="note-spark">✦</span><strong>مساحتك، حكايتك</strong><p>شارك لحظاتك وابقَ قريباً ممن تحب.</p></div>
          {session && <button className="nav-item muted" onClick={()=>supabase.auth.signOut()}><Icon name="logout"/><span>تسجيل الخروج</span></button>}
        </div>
      </aside>

      <main className="feed-column">
        <section className="welcome-row"><div><span className="eyebrow">مساحة تجمعنا</span><h1>أهلاً بك في وِصال <span>✦</span></h1><p>شارك لحظتك، واكتشف حكايات الآخرين.</p></div><div className="welcome-orb">و</div></section>

        {activeNav==='saved' ? <section className='page-panel'><h2>المنشورات المحفوظة</h2>{savedPosts.length?savedPosts.map(post=><article className='post-card' key={post.id}><div className='post-head'><div className='author'><Avatar name={post.profiles?.display_name||post.profiles?.username} url={post.profiles?.avatar_url}/><div><strong>{post.profiles?.display_name||post.profiles?.username||'عضو وِصال'}</strong><small>@{post.profiles?.username||'wisal_member'} · {timeAgo(post.created_at)}</small></div></div><button className='icon-button' onClick={()=>toggleSavePost(post)} aria-label='إلغاء الحفظ'><Icon name='bookmark'/></button></div><p className='post-content'>{post.content}</p>{post.media_url&&<img className='post-media' src={post.media_url} alt='مرفق المنشور'/>}<button className='action' onClick={()=>sharePost(post)}><Icon name='send'/><span>مشاركة</span></button></article>):<p className='empty-state'>لم تحفظ أي منشورات بعد.</p>}</section> : activeNav==='reels' ? <ReelsView onMessage={setMessage} session={session} onRequireAuth={()=>{setAuthMode('login');setAuthOpen(true)}}/> : activeNav==='search' ? <ExploreView people={people} term={searchTerm} setTerm={setSearchTerm} onFollow={followPerson} onChat={openChat}/> : activeNav==='heart' ? <NotificationsView items={notifications}/> : activeNav==='send' ? <MessagesView people={people} conversations={conversations} selected={selectedChat} items={chatMessages} draft={chatDraft} setDraft={setChatDraft} onSelect={openChat} onSend={sendChat} me={session?.user?.id}/> : activeNav==='user' ? (session ? <ProfileView draft={profileDraft} setDraft={setProfileDraft} onSave={saveProfile} busy={savingProfile} email={session.user.email}/> : <section className='page-panel'>سجّل الدخول لعرض ملفك الشخصي.</section>) : <><section className="stories-card"><div className="section-heading"><h2>القصص</h2><button onClick={()=>loadStories()}>تحديث</button></div><div className="stories-list"><button className="story" onClick={()=>{if(!session){setAuthMode('login');setAuthOpen(true)}else document.getElementById('wisal-story-file')?.click()}}><span className="story-ring own"><span>+</span></span><small>قصتك</small></button>{stories.map(s=><button key={s.id} className="story" onClick={()=>setSelectedStory(s)}><span className="story-ring"><Avatar name={s.profiles?.display_name||s.profiles?.username} url={s.profiles?.avatar_url}/></span><small>{s.profiles?.username||s.profiles?.display_name||'عضو'}</small></button>)}</div>{session&&<form className="story-upload-form" onSubmit={publishStory}><input id="wisal-story-file" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" onChange={e=>setStoryFile(e.target.files?.[0]||null)}/><input value={storyCaption} onChange={e=>setStoryCaption(e.target.value)} placeholder="وصف القصة (اختياري)" maxLength="180"/><button className="btn btn-outline" disabled={storyBusy||!storyFile}>{storyBusy?'جارٍ النشر…':'نشر القصة'}</button></form>}</section>

        <section className="composer-card">
          <div className="composer-top"><Avatar name={displayName} url={profile?.avatar_url} size="lg"/><textarea value={composer} onChange={e=>setComposer(e.target.value)} placeholder={session?'ما الذي يدور في بالك؟':'شارك أفكارك مع مجتمع وِصال…'} rows="2"/></div>
          <div className="composer-bottom"><span className="composer-hint">كن قريباً، وشارك بلطف 🤍</span><button className="btn btn-primary" disabled={posting||!composer.trim()} onClick={createPost}>{posting?'جارٍ النشر…':<><Icon name="send"/> نشر</>}</button></div>
        </section>

        <div className="feed-title"><h2>آخر المنشورات</h2><span>الأحدث من المجتمع</span></div>
        {loading ? <div className="loading-card"><span className="spinner"/> جارٍ تحميل المنشورات…</div> : postList.length===0 ? <div className="empty-state"><strong>لا توجد منشورات بعد</strong><p>ابدأ أول منشور في مجتمع وِصال.</p></div> : postList.map(post=>{
          const author=post.profiles?.display_name||post.profiles?.username||'عضو وِصال';
          const isLiked=liked[post.id] ?? post.likes?.some(l=>l.user_id===session?.user?.id);
          return <article className="post-card" id={'post-'+post.id} key={post.id}>
            <div className="post-head"><div className="author"><Avatar name={author} url={post.profiles?.avatar_url}/><div><strong>{author}</strong><small>@{post.profiles?.username||'wisal_member'} · {timeAgo(post.created_at)}</small></div></div><button className="icon-button" aria-label="المزيد" onClick={()=>setMessage('خيارات المنشور ستتوفر قريباً.')}><Icon name="more"/></button></div>
            <p className="post-content">{post.content}</p>
            {post.media_url&&<img className="post-media" src={post.media_url} alt="مرفق المنشور"/>}
            <div className="post-stats"><span>{post.likes?.length||0} إعجاب</span><button onClick={()=>setOpenComments(openComments===post.id?null:post.id)}>{post.comments?.length||0} تعليق</button></div>
            <div className="post-actions"><button className={isLiked?'action liked':'action'} onClick={()=>toggleLike(post)}><Icon name="heart"/><span>{isLiked?'أعجبني':'إعجاب'}</span></button><button className="action" onClick={()=>setOpenComments(openComments===post.id?null:post.id)}><Icon name="comment"/><span>تعليق</span></button><button className="action" onClick={()=>sharePost(post)}><Icon name="send"/><span>مشاركة</span></button><button className={savedPostIds.includes(post.id)?'action save saved':'action save'} onClick={()=>toggleSavePost(post)} aria-label={savedPostIds.includes(post.id)?'إلغاء الحفظ':'حفظ المنشور'}><Icon name="bookmark"/><span>{savedPostIds.includes(post.id)?'محفوظ':'حفظ'}</span></button></div>
            {openComments===post.id&&<div className="comments-area">{(post.comments||[]).map(c=><p key={c.id}><b>@{c.profiles?.username||'عضو'}</b> {c.content}</p>)}{<div className="comment-input"><input value={commentText[post.id]||''} onChange={e=>setCommentText(v=>({...v,[post.id]:e.target.value}))} placeholder="اكتب تعليقاً…"/><button onClick={()=>addComment(post)}>إرسال</button></div>}</div>}
          </article>
        })}</>}
      </main>

      <aside className="right-column">
        <section className="profile-summary"><div className="summary-cover"/><div className="summary-body"><Avatar name={displayName} url={profile?.avatar_url} size="xl"/><strong>{displayName}</strong><span>@{profile?.username||'انضم_إلى_وصال'}</span><div className="summary-stats"><div><b>{posts.filter(p=>p.user_id===session?.user?.id).length}</b><small>منشوراتي</small></div><div><b>{followStats.followers}</b><small>متابعون</small></div><div><b>{followStats.following}</b><small>أتابع</small></div></div><button className="btn btn-outline" onClick={()=>session?setActiveNav('user'):setAuthOpen(true)}>{session?'عرض الملف الشخصي':'انضم إلى وِصال'}</button></div></section>
        <section className="suggestions"><div className="section-heading"><h2>اقتراحات لك</h2><button onClick={()=>setActiveNav('search')}>عرض الكل</button></div>{people.filter(p=>!p.followed).slice(0,3).map(p=><div className="suggestion" key={p.id}><Avatar name={p.display_name||p.username} url={p.avatar_url} size="sm"/><div><b>{p.display_name||p.username||'عضو وِصال'}</b><small>@{p.username||'wisal_member'}</small></div><button onClick={()=>followPerson(p)}>متابعة</button></div>)}{!people.filter(p=>!p.followed).length&&<p className="empty-suggestions">لا توجد اقتراحات جديدة الآن.</p>}</section>
        <div className="footer-links">حول وِصال · الخصوصية · المساعدة<br/>© 2026 وِصال</div>
      </aside>
    </div>

    <nav className="mobile-nav">{[['home','الرئيسية'],['reels','Reels'],['search','استكشف'],['send','الرسائل'],['saved','الحفظ'],['heart','الإشعارات'],['user','حسابي']].map(([id,label])=><button key={id} className={activeNav===id?'active':''} onClick={()=>{if((id==='send'||id==='user'||id==='heart'||id==='saved')&&!session){setAuthMode('login');setAuthOpen(true);return}setActiveNav(id)}}><Icon name={id==='profile'?'user':id}/><small>{label}</small></button>)}</nav>

    {selectedStory&&<div className="modal-backdrop" onClick={()=>setSelectedStory(null)}><section className="story-viewer" onClick={e=>e.stopPropagation()}><button className="modal-close" onClick={()=>setSelectedStory(null)} aria-label="إغلاق"><Icon name="close"/></button><div className="story-viewer-head"><Avatar name={selectedStory.profiles?.display_name||selectedStory.profiles?.username} url={selectedStory.profiles?.avatar_url}/><b>{selectedStory.profiles?.display_name||selectedStory.profiles?.username||'عضو وِصال'}</b><small>{timeAgo(selectedStory.created_at)}</small></div>{selectedStory.media_type==='video'?<video src={selectedStory.media_url} controls autoPlay playsInline/>:<img src={selectedStory.media_url} alt="قصة من وِصال"/>}{selectedStory.caption&&<p>{selectedStory.caption}</p>}</section></div>}
    {message&&<div className="toast" role="status"><span>{message}</span><button onClick={()=>setMessage('')}><Icon name="close"/></button></div>}

    {authOpen&&<div className="modal-backdrop" onClick={()=>setAuthOpen(false)}><section className="auth-modal instagram-auth" onClick={e=>e.stopPropagation()}><button className="modal-close" aria-label="إغلاق" onClick={()=>setAuthOpen(false)}><Icon name="close"/></button><div className="auth-brand-lockup"><span className="auth-brand-icon">و</span><strong>وِصال</strong></div><h2>{authMode==='login'?'تسجيل الدخول إلى وِصال':'إنشاء حساب جديد'}</h2><p className="auth-subtitle">{authMode==='login'?'تابع أصدقاءك وشارك لحظاتك اليومية.':'انضم إلى مجتمع وِصال وابدأ مشاركة لحظاتك.'}</p><form onSubmit={handleAuth}>{authMode==='signup'&&<label>اسم المستخدم<input required value={username} onChange={e=>setUsername(e.target.value)} placeholder="اسم المستخدم" autoComplete="username"/></label>}<label>البريد الإلكتروني<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="البريد الإلكتروني" autoComplete="email"/></label><label>كلمة المرور<input required minLength="6" type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="كلمة المرور" autoComplete={authMode==='login'?'current-password':'new-password'}/></label><button className="btn btn-primary full auth-submit" disabled={busy}>{busy?'جارٍ المتابعة…':authMode==='login'?'تسجيل الدخول':'إنشاء حساب'}</button></form>{message&&<p className="auth-message">{message}</p>}<div className="auth-divider"><span>أو</span></div><div className="auth-switch">{authMode==='login'?'ليس لديك حساب؟':'لديك حساب بالفعل؟'} <button onClick={()=>{setAuthMode(authMode==='login'?'signup':'login');setMessage('')}}>{authMode==='login'?'إنشاء حساب جديد':'تسجيل الدخول'}</button></div><p className="auth-terms">بمتابعتك، أنت تنضم إلى مجتمع وِصال.</p></section></div>}
  </div>;
}