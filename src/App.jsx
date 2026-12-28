import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './supabase';
import { buildEditorFilter, createTimelineClip, getAudioFadeGain, getStickerKeyframeValues, getTextKeyframeValues, isOverlayVisible, isTextLayerVisible, moveTimelineClip, removeTimelineClip, upsertStickerKeyframe, upsertTextKeyframe, updateTimelineClipTrim } from './editorTimeline';

const initials = (name='') => name.trim().slice(0,1) || 'W';
const authRedirectUrl = () => new URL(import.meta.env.BASE_URL || '/', window.location.origin).toString();
const normalizeEmail = (value='') => value.trim().toLowerCase();
const authErrorMessage = (error) => {
  const message = error?.message || '';
  if (/invalid login credentials/i.test(message)) return 'Incorrect email or password. Check your details or use “Forgot password?”.';
  if (/email not confirmed/i.test(message)) return 'Please verify your email address before signing in. Open the confirmation email and try again.';
  if (/password.*(weak|short|characters)/i.test(message)) return 'Your password is too short or weak. Use at least 8 characters.';
  if (/rate limit|too many requests/i.test(message)) return 'Too many attempts. Please wait a moment and try again.';
  return message || 'Something went wrong. Please try again.';
};
const timeAgo = (date) => {
  const mins = Math.max(1, Math.floor((Date.now()-new Date(date).getTime())/60000));
  return mins < 60 ? `${mins}m ago` : mins < 1440 ? `${Math.floor(mins/60)}h ago` : `${Math.floor(mins/1440)}d ago`;
};

function Avatar({name, url, size='md', ring=false}) {
  return <span className={`avatar ${size} ${ring?'ring':''}`}>{url ? <img src={url} alt="" /> : initials(name)}</span>;
}

function ReelsView({session,onMessage,onRequireAuth,createRequest=0}) {
  const [reels,setReels] = useState([]);
  const [loading,setLoading] = useState(true);
  const [uploading,setUploading] = useState(false);
  const [caption,setCaption] = useState('');
  const [videoFile,setVideoFile] = useState(null);
  const [timelineClips,setTimelineClips] = useState([]);
  const [activeTimelineClipId,setActiveTimelineClipId] = useState(null);
  const [videoPreviewUrl,setVideoPreviewUrl] = useState('');
  const [videoDuration,setVideoDuration] = useState(0);
  const [trimStart,setTrimStart] = useState(0);
  const [trimEnd,setTrimEnd] = useState(0);
  const [showUpload,setShowUpload] = useState(false);
  const [editorTool,setEditorTool] = useState('trim');
  const [captionBusy,setCaptionBusy] = useState(false);
  const [captionStatus,setCaptionStatus] = useState('');
  const [overlayText,setOverlayText] = useState('');
  const [textLayers,setTextLayers] = useState([]);
  const [activeTextLayerId,setActiveTextLayerId] = useState(null);
  const [keyframeStatus,setKeyframeStatus] = useState('');
  const [stickerLayers,setStickerLayers] = useState([]);
  const [activeStickerId,setActiveStickerId] = useState(null);
  const [selectedFilter,setSelectedFilter] = useState('none');
  const [colorAdjustments,setColorAdjustments] = useState({brightness:1,contrast:1,saturation:1,warmth:0});
  const [transitionDuration,setTransitionDuration] = useState(0.35);
  const [transitionStyle,setTransitionStyle] = useState('fade');
  const [playbackSpeed,setPlaybackSpeed] = useState(1);
  const [cropMode,setCropMode] = useState('cover');
  const [videoVolume,setVideoVolume] = useState(1);
  const [editorRotation,setEditorRotation] = useState(0);
  const [editorMirror,setEditorMirror] = useState(false);
  const [editorPlaying,setEditorPlaying] = useState(false);
  const [textPosition,setTextPosition] = useState('center');
  const [textColor,setTextColor] = useState('#ffffff');
  const [musicFile,setMusicFile] = useState(null);
  const [musicPreviewUrl,setMusicPreviewUrl] = useState('');
  const [musicVolume,setMusicVolume] = useState(0.8);
  const [videoFadeIn,setVideoFadeIn] = useState(0);
  const [videoFadeOut,setVideoFadeOut] = useState(0);
  const [musicFadeIn,setMusicFadeIn] = useState(0);
  const [musicFadeOut,setMusicFadeOut] = useState(0);
  const [playhead,setPlayhead] = useState(0);
  const [timelineZoom,setTimelineZoom] = useState(1);
  const [clipSegments,setClipSegments] = useState([]);
  const [activeSegmentId,setActiveSegmentId] = useState(null);
  const editorUndoRef = useRef([]);
  const editorRedoRef = useRef([]);
  const [,setEditorHistoryVersion] = useState(0);

  const creatorVideoRef = useRef(null);
  const videoInputRef = useRef(null);
  const audioInputRef = useRef(null);
  const editorFilters = {none:'none',vivid:'saturate(1.35) contrast(1.08)',warm:'sepia(.22) saturate(1.18)',mono:'grayscale(1)',cinema:'contrast(1.18) saturate(.82) brightness(.94)'};
  const editorVisualFilter = buildEditorFilter(editorFilters,selectedFilter,colorAdjustments);

  const [commentText,setCommentText] = useState({});
  const [openComments,setOpenComments] = useState(null);
  const [busyLike,setBusyLike] = useState({});
  const [muted,setMuted] = useState(true);
  const feedRef = useRef(null);
  const videoRefs = useRef({});

  async function loadReels() {
    setLoading(true);
    try {
      const {data,error} = await supabase.from('reels')
        .select('id,user_id,video_url,caption,created_at,profiles!reels_user_id_fkey(username,display_name,avatar_url),reel_likes(user_id),reel_comments(id,content,created_at,profiles!reel_comments_user_id_fkey(username))')
        .order('created_at',{ascending:false}).limit(30);
      if(error) throw error;
      setReels(data||[]);
    } catch(error) {
      onMessage('Could not load Reels: '+(error.message||'Please try again.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(()=>{loadReels();},[]);
  useEffect(()=>{if(createRequest>0)setShowUpload(true);},[createRequest]);
  useEffect(()=>{
    const root=feedRef.current;
    if(!root||!reels.length||typeof IntersectionObserver==='undefined')return;
    const observer=new IntersectionObserver(entries=>{
      entries.forEach(entry=>{
        const video=entry.target.querySelector('video');
        if(entry.isIntersecting&&entry.intersectionRatio>=0.7){
          entry.target.dataset.active='true';
          if(video){video.muted=muted;video.play().catch(()=>{});}
        }else{
          delete entry.target.dataset.active;
          if(video)video.pause();
        }
      });
    },{root,threshold:[0.25,0.7,0.9]});
    root.querySelectorAll('.reel-card').forEach(card=>observer.observe(card));
    const handleVisibility=()=>{
      if(document.hidden){
        Object.values(videoRefs.current).forEach(video=>video?.pause());
      }else{
        const current=root.querySelector('.reel-card[data-active="true"] video');
        current?.play().catch(()=>{});
      }
    };
    document.addEventListener('visibilitychange',handleVisibility);
    return()=>{
      observer.disconnect();
      document.removeEventListener('visibilitychange',handleVisibility);
    };
  },[reels,muted]);
  useEffect(()=>{Object.values(videoRefs.current).forEach(video=>{if(video)video.muted=muted;});},[muted]);
  useEffect(()=>{if(!videoFile){setVideoPreviewUrl('');return;}const url=URL.createObjectURL(videoFile);setVideoPreviewUrl(url);return()=>URL.revokeObjectURL(url)},[videoFile]);

  async function addTimelineVideos(fileList) {
    const files=Array.from(fileList||[]).filter(file=>['video/mp4','video/webm','video/quicktime'].includes(file.type));
    if(!files.length)return;
    const existing=timelineClips.length?timelineClips:[];
    const additions=[];
    for(const file of files){
      const duration=await new Promise(resolve=>{
        const probe=document.createElement('video');const url=URL.createObjectURL(file);probe.preload='metadata';
        probe.onloadedmetadata=()=>{const value=Number.isFinite(probe.duration)?probe.duration:0;URL.revokeObjectURL(url);resolve(value);};
        probe.onerror=()=>{URL.revokeObjectURL(url);resolve(0);};probe.src=url;
      });
      if(duration>0)additions.push(createTimelineClip(file,duration));
    }
    if(!additions.length){onMessage('Could not read the selected videos. Try MP4, WebM or MOV files.');return;}
    const next=[...existing,...additions];setTimelineClips(next);
    if(!activeTimelineClipId){const first=next[0];setActiveTimelineClipId(first.id);setVideoFile(first.file);setVideoDuration(first.duration);setTrimStart(first.trimStart);setTrimEnd(first.trimEnd);setClipSegments([{id:1,start:0,end:first.duration}]);setActiveSegmentId(1);}
    if(additions.length<files.length)onMessage('Some selected files could not be read and were skipped.');
  }
  useEffect(()=>{if(!activeTimelineClipId||!videoDuration)return;setTimelineClips(items=>items.map(clip=>clip.id===activeTimelineClipId?{...clip,trimStart:Math.max(0,Math.min(trimStart,clip.duration-.15)),trimEnd:Math.min(clip.duration,Math.max(trimEnd,trimStart+.15))}:clip));},[activeTimelineClipId,trimStart,trimEnd,videoDuration]);

  function selectTimelineClip(clip) {
    if(!clip||clip.id===activeTimelineClipId)return;
    creatorVideoRef.current?.pause();setEditorPlaying(false);setActiveTimelineClipId(clip.id);setVideoFile(clip.file);setVideoDuration(clip.duration);setTrimStart(clip.trimStart);setTrimEnd(clip.trimEnd);setClipSegments([{id:1,start:clip.trimStart,end:clip.trimEnd}]);setActiveSegmentId(1);setPlayhead(clip.trimStart);
  }
  function reorderTimelineClip(index,direction) {
    const target=index+direction;if(target<0||target>=timelineClips.length)return;
    setTimelineClips(items=>moveTimelineClip(items,index,target));
  }

  function dropTimelineClip(targetId,event) {
    event.preventDefault();
    const sourceId=event.dataTransfer?.getData('text/plain');
    if(!sourceId||sourceId===targetId)return;
    const from=timelineClips.findIndex(clip=>clip.id===sourceId);
    const to=timelineClips.findIndex(clip=>clip.id===targetId);
    if(from<0||to<0)return;
    setTimelineClips(items=>moveTimelineClip(items,from,to));
  }
  function deleteTimelineClip(id) {
    const next=removeTimelineClip(timelineClips,id);setTimelineClips(next);
    if(id===activeTimelineClipId){const nextActive=next[0]||null;setActiveTimelineClipId(nextActive?.id||null);setVideoFile(nextActive?.file||null);setVideoDuration(nextActive?.duration||0);setTrimStart(nextActive?.trimStart||0);setTrimEnd(nextActive?.trimEnd||0);setClipSegments(nextActive?[{id:1,start:0,end:nextActive.duration}]:[]);setActiveSegmentId(nextActive?1:null);setPlayhead(0);}
  }


  function captureEditorSnapshot() {
    return {
      textLayers:textLayers.map(layer=>({...layer})),
      activeTextLayerId,
      stickerLayers:stickerLayers.map(layer=>({...layer})),
      activeStickerId,
      clipSegments:clipSegments.map(segment=>({...segment})),
      activeSegmentId,
      trimStart,
      trimEnd
    };
  }
  function rememberEditorChange() {
    editorUndoRef.current=[...editorUndoRef.current.slice(-39),captureEditorSnapshot()];
    editorRedoRef.current=[];
    setEditorHistoryVersion(value=>value+1);
  }
  function restoreEditorSnapshot(snapshot) {
    setTextLayers(snapshot.textLayers.map(layer=>({...layer})));
    setActiveTextLayerId(snapshot.activeTextLayerId);
    setStickerLayers((snapshot.stickerLayers||[]).map(layer=>({...layer})));
    setActiveStickerId(snapshot.activeStickerId??null);
    setClipSegments(snapshot.clipSegments.map(segment=>({...segment})));
    setActiveSegmentId(snapshot.activeSegmentId);
    setTrimStart(snapshot.trimStart);
    setTrimEnd(snapshot.trimEnd);
    setEditorHistoryVersion(value=>value+1);
  }
  function undoEditorChange() {
    if(!editorUndoRef.current.length)return;
    editorRedoRef.current=[...editorRedoRef.current,captureEditorSnapshot()];
    const previous=editorUndoRef.current.pop();
    restoreEditorSnapshot(previous);
  }
  function redoEditorChange() {
    if(!editorRedoRef.current.length)return;
    editorUndoRef.current=[...editorUndoRef.current,captureEditorSnapshot()];
    const next=editorRedoRef.current.pop();
    restoreEditorSnapshot(next);
  }

  function resetEditor() {
    setEditorTool('trim');setOverlayText('');setTextLayers([]);setActiveTextLayerId(null);setStickerLayers([]);setActiveStickerId(null);setSelectedFilter('none');setColorAdjustments({brightness:1,contrast:1,saturation:1,warmth:0});setPlaybackSpeed(1);setCropMode('cover');setVideoVolume(1);setEditorRotation(0);setEditorMirror(false);setTextPosition('center');setTextColor('#ffffff');setTrimStart(0);setTrimEnd(videoDuration);
    if(creatorVideoRef.current){creatorVideoRef.current.playbackRate=1;creatorVideoRef.current.volume=1;creatorVideoRef.current.pause();}
    setEditorPlaying(false);setClipSegments(videoDuration?[{id:1,start:0,end:videoDuration}]:[]);setActiveSegmentId(1);setMusicFile(null);setMusicPreviewUrl('');setMusicVolume(.8);setVideoFadeIn(0);setVideoFadeOut(0);setMusicFadeIn(0);setMusicFadeOut(0);setPlayhead(0);
  }

  function addTextLayer() {
    rememberEditorChange();
    const id=Date.now();
    const start=Math.max(0,Math.min(playhead,Math.max(0,videoDuration-.5)));
    const layer={id,clipId:activeTimelineClipId||'single',text:'New text',start,end:Math.max(start+.5,videoDuration||start+3),position:'center',color:'#ffffff'};
    setTextLayers(items=>[...items,layer]);setActiveTextLayerId(id);setEditorTool('text');
  }
  function updateTextLayer(id,patch) { rememberEditorChange();setTextLayers(items=>items.map(layer=>layer.id===id?{...layer,...patch}:layer)); }
  function addSticker(emoji) {
    rememberEditorChange();
    const id=Date.now()+Math.random();
    const start=Math.max(0,Math.min(playhead,Math.max(0,videoDuration-.5)));
    const layer={id,clipId:activeTimelineClipId||'single',emoji,start,end:Math.max(start+.5,videoDuration||start+3),x:50,y:50,size:76,rotation:0};
    setStickerLayers(items=>[...items,layer]);setActiveStickerId(id);
  }
  function updateSticker(id,patch) { rememberEditorChange();setStickerLayers(items=>items.map(layer=>layer.id===id?{...layer,...patch}:layer)); }
  function addStickerKeyframe(layer) {
    if(!layer)return;
    rememberEditorChange();
    setStickerLayers(items=>items.map(item=>item.id===layer.id?{...item,keyframes:upsertStickerKeyframe(item,playhead,getStickerKeyframeValues(item,playhead))}:item));
    setKeyframeStatus('Sticker keyframe added at '+playhead.toFixed(1)+'s');
  }
  function updateActiveStickerKeyframe(layer,patch) {
    if(!layer)return;
    rememberEditorChange();
    setStickerLayers(items=>items.map(item=>item.id===layer.id?{...item,keyframes:upsertStickerKeyframe(item,playhead,patch)}:item));
    setKeyframeStatus('Sticker animation updated at '+playhead.toFixed(1)+'s');
  }

  function addTextKeyframe(layer) {
    if(!layer)return;
    rememberEditorChange();
    setTextLayers(items=>items.map(item=>item.id===layer.id?{...item,keyframes:upsertTextKeyframe(item,playhead,getTextKeyframeValues(item,playhead))}:item));
    setKeyframeStatus('Keyframe added at '+playhead.toFixed(1)+'s');
  }
  function updateActiveTextKeyframe(layer,patch) {
    if(!layer)return;
    rememberEditorChange();
    setTextLayers(items=>items.map(item=>item.id===layer.id?{...item,keyframes:upsertTextKeyframe(item,playhead,patch)}:item));
    setKeyframeStatus('Animation updated at '+playhead.toFixed(1)+'s');
  }

  async function generateAutoCaptions() {
    if(!session?.user){onRequireAuth();return;}
    if(!videoFile){onMessage('Choose a video clip first.');return;}
    if(videoFile.size>25*1024*1024){setCaptionStatus('This clip is larger than 25 MB. Choose a shorter clip for automatic captions.');return;}
    setCaptionBusy(true);setCaptionStatus('Uploading clip audio for transcription…');
    try {
      const form=new FormData();
      form.append('file',videoFile,videoFile.name||'clip.mp4');
      const {data,error}=await supabase.functions.invoke('wisal-transcribe',{body:form});
      if(error)throw error;
      if(data?.error)throw new Error(data.error);
      const segments=Array.isArray(data?.segments)?data.segments:[];
      const clipId=activeTimelineClipId||'single';
      const generated=segments.map((segment,index)=>{
        const start=Math.max(0,Number(segment.start)||0);
        const end=Math.min(videoDuration||Number(segment.end)||0,Number(segment.end)||start+2);
        const text=String(segment.text||'').trim();
        return {id:Date.now()+index,clipId,text,start,end,position:'bottom',color:'#ffffff'};
      }).filter(layer=>layer.text&&layer.end>layer.start);
      const fallback=String(data?.text||'').trim();
      const layers=generated.length?generated:(fallback?[{id:Date.now(),clipId,text:fallback,start:0,end:videoDuration||3,position:'bottom',color:'#ffffff'}]:[]);
      if(!layers.length)throw new Error('No speech was detected in this clip.');
      rememberEditorChange();
      setTextLayers(items=>[...items,...layers]);
      setActiveTextLayerId(layers[0].id);
      setEditorTool('text');
      setCaptionStatus('Added '+layers.length+' timed caption '+(layers.length===1?'layer.':'layers.')+' Review the text before exporting.');
    } catch(error) {
      const message=error?.message||'Automatic captions could not be generated.';
      setCaptionStatus(message.includes('Failed to send')?'Could not reach the transcription service. Check your connection and try again.':message);
    } finally {setCaptionBusy(false);}
  }

  function chooseMusic(file) {
    if(!file)return;
    if(musicPreviewUrl)URL.revokeObjectURL(musicPreviewUrl);
    setMusicFile(file);setMusicPreviewUrl(URL.createObjectURL(file));
  }

  async function toggleEditorPlayback() {
    const video=creatorVideoRef.current;if(!video)return;
    try{if(video.paused){await video.play();setEditorPlaying(true);}else{video.pause();setEditorPlaying(false);}}catch(error){onMessage('Could not play this video. Try selecting another clip.');}
  }

  async function prepareReelVideo(file) {
    const sources=(timelineClips.length?timelineClips:[{id:'single',file,duration:videoDuration,trimStart,trimEnd}])
      .map(clip=>({...clip,trimStart:clip.id===activeTimelineClipId?trimStart:clip.trimStart,trimEnd:clip.id===activeTimelineClipId?trimEnd:clip.trimEnd}))
      .filter(clip=>clip.file&&clip.trimEnd-clip.trimStart>=0.15);
    if(!sources.length)throw new Error('Keep at least one video clip before exporting.');
    const exportJobs=sources.flatMap(clip=>{
      const isActive=clip.id===activeTimelineClipId||sources.length===1;
      const segments=isActive&&clipSegments.length
        ?clipSegments.map(segment=>({start:Math.max(segment.start,clip.trimStart),end:Math.min(segment.end,clip.trimEnd)})).filter(segment=>segment.end-segment.start>=0.15)
        :[{start:clip.trimStart,end:clip.trimEnd}];
      return segments.map(segment=>({clip,start:segment.start,end:segment.end}));
    });
    if(!exportJobs.length)throw new Error('Keep at least one video segment before exporting.');
    const hasEdits=sources.length>1||trimStart>0.05||trimEnd<videoDuration-0.1||
      clipSegments.length>1||(clipSegments[0]&&(clipSegments[0].start>0.05||clipSegments[0].end<videoDuration-0.1))||
      playbackSpeed!==1||selectedFilter!=='none'||textLayers.some(layer=>layer.text.trim())||
      cropMode!=='cover'||editorRotation!==0||editorMirror||musicFile||transitionDuration>0||videoFadeIn>0||videoFadeOut>0||musicFadeIn>0||musicFadeOut>0||stickerLayers.length>0;
    if(!hasEdits)return file;
    if(!window.MediaRecorder)throw new Error('Video export is not supported in this browser. Try Chrome on Android.');
    const video=document.createElement('video');
    video.playsInline=true;video.preload='auto';video.volume=videoVolume;video.muted=videoVolume===0;
    const canvas=document.createElement('canvas');canvas.width=720;canvas.height=1280;
    const ctx=canvas.getContext('2d');
    if(!ctx)throw new Error('Could not start the video editor on this device.');
    let sourceStream=null,outputStream=null,musicStream=null,musicElement=null,audioContext=null,audioDestination=null,videoAudioSource=null,videoGain=null,musicAudioSource=null,musicGain=null,raf=0,exportTimer=null;
    const sourceUrls=[];
    const waitForMetadata=()=>new Promise((resolve,reject)=>{
      if(video.readyState>=1&&video.videoWidth){resolve();return;}
      const loaded=()=>{cleanup();resolve();};const failed=()=>{cleanup();reject(new Error('Could not read one of the selected videos. Try MP4 or WebM.'));};
      const cleanup=()=>{video.removeEventListener('loadedmetadata',loaded);video.removeEventListener('error',failed);};
      video.addEventListener('loadedmetadata',loaded,{once:true});video.addEventListener('error',failed,{once:true});
    });
    const loadSource=async clip=>{
      const url=URL.createObjectURL(clip.file);sourceUrls.push(url);
      video.pause();
      await new Promise((resolve,reject)=>{
        const loaded=()=>{cleanup();resolve();};
        const failed=()=>{cleanup();reject(new Error('Could not read one of the selected videos. Try MP4 or WebM.'));};
        const cleanup=()=>{video.removeEventListener('loadedmetadata',loaded);video.removeEventListener('error',failed);};
        video.addEventListener('loadedmetadata',loaded,{once:true});
        video.addEventListener('error',failed,{once:true});
        video.src=url;video.load();
      });
      if(!video.videoWidth||!video.videoHeight)throw new Error('A selected video has invalid dimensions.');
    };
    try {
      await loadSource(exportJobs[0].clip);
      if(!canvas.captureStream)throw new Error('Edited video export is not supported in this browser. Try the latest Chrome.');
      const seekTo=time=>new Promise((resolve,reject)=>{
        if(Math.abs(video.currentTime-time)<0.025){resolve();return;}
        const done=()=>{cleanup();resolve();};const failed=()=>{cleanup();reject(new Error('Could not seek in one of the selected videos.'));};
        const cleanup=()=>{video.removeEventListener('seeked',done);video.removeEventListener('error',failed);};
        video.addEventListener('seeked',done,{once:true});video.addEventListener('error',failed,{once:true});video.currentTime=time;
      });
      const mimeType=['video/webm;codecs=vp9,opus','video/webm;codecs=vp8,opus','video/webm'].find(type=>MediaRecorder.isTypeSupported(type));
      if(!mimeType)throw new Error('This browser cannot encode the edited video. Try the latest Chrome.');
      outputStream=canvas.captureStream(30);
      const AudioContextCtor=window.AudioContext||window.webkitAudioContext;
      if(AudioContextCtor){
        audioContext=new AudioContextCtor();audioDestination=audioContext.createMediaStreamDestination();
        videoAudioSource=audioContext.createMediaElementSource(video);videoGain=audioContext.createGain();videoGain.gain.value=videoVolume;
        videoAudioSource.connect(videoGain);videoGain.connect(audioDestination);
        audioDestination.stream.getAudioTracks().forEach(track=>outputStream.addTrack(track));
        video.muted=false;video.volume=1;await audioContext.resume();
      }else{
        if(videoFadeIn>0||videoFadeOut>0||musicFadeIn>0||musicFadeOut>0)throw new Error('Audio fades require Web Audio support. Please use the latest Chrome on Android.');
        if(sources.length>1)throw new Error('This browser cannot safely mix audio across multiple clips. Try the latest Chrome on Android.');
        const capture=video.captureStream||video.mozCaptureStream;
        if(capture){sourceStream=capture.call(video);sourceStream.getAudioTracks().forEach(track=>outputStream.addTrack(track));}
      }
      if(musicFile){
        const musicUrl=URL.createObjectURL(musicFile);
        musicElement=new Audio(musicUrl);musicElement.loop=true;musicElement.volume=musicVolume;musicElement.preload='auto';
        await new Promise((resolve,reject)=>{musicElement.oncanplaythrough=resolve;musicElement.onerror=()=>reject(new Error('Could not load the selected music track.'));musicElement.load();});
        if(audioContext&&audioDestination){
          musicAudioSource=audioContext.createMediaElementSource(musicElement);musicGain=audioContext.createGain();musicGain.gain.value=musicVolume;
          musicAudioSource.connect(musicGain);musicGain.connect(audioDestination);musicElement.volume=1;
        }else{
          const audioCapture=musicElement.captureStream||musicElement.mozCaptureStream;
          if(!audioCapture)throw new Error('Music track export is not supported in this browser.');
          musicStream=audioCapture.call(musicElement);musicStream.getAudioTracks().forEach(track=>outputStream.addTrack(track));
        }
        musicElement.currentTime=0;
      }
      const recorder=new MediaRecorder(outputStream,{mimeType});const chunks=[];
      const finished=new Promise((resolve,reject)=>{
        recorder.ondataavailable=event=>{if(event.data?.size)chunks.push(event.data);};
        recorder.onerror=()=>reject(new Error('Video export failed. Try fewer or shorter clips.'));
        recorder.onstop=()=>resolve(new Blob(chunks,{type:recorder.mimeType||mimeType}));
      });
      let activeExportClipId=exportJobs[0].clip.id;
      let activeExportJob=exportJobs[0];
      let completedOutputDuration=0;
      const totalOutputDuration=exportJobs.reduce((sum,job)=>sum+(job.end-job.start)/playbackSpeed,0);
      const drawFrame=()=>{
        if(video.readyState>=2&&video.videoWidth&&video.videoHeight){
          const width=canvas.width,height=canvas.height,rotation=((editorRotation%360)+360)%360;
          ctx.save();ctx.fillStyle='#000';ctx.fillRect(0,0,width,height);
          const elapsed=activeExportJob?Math.max(0,video.currentTime-activeExportJob.start):0;
          const remaining=activeExportJob?Math.max(0,activeExportJob.end-video.currentTime):0;
          if(videoGain&&activeExportJob){const segmentDuration=activeExportJob.end-activeExportJob.start;videoGain.gain.setTargetAtTime(getAudioFadeGain(elapsed,segmentDuration,videoFadeIn,videoFadeOut,videoVolume),audioContext.currentTime,.015);}
          if(musicGain){const outputTime=completedOutputDuration+elapsed/playbackSpeed;musicGain.gain.setTargetAtTime(getAudioFadeGain(outputTime,totalOutputDuration,musicFadeIn,musicFadeOut,musicVolume),audioContext.currentTime,.015);}
          const fadeProgress=transitionDuration>0&&activeExportJob?Math.max(0,Math.min(1,elapsed/transitionDuration,remaining/transitionDuration)):1;
          const edgeProgress=1-fadeProgress;
          const zoomScale=transitionStyle==='zoom'?1+edgeProgress*.16:1;
          const slideOffset=transitionStyle==='slide'?((elapsed<transitionDuration?1-elapsed/transitionDuration:0)-(remaining<transitionDuration?1-remaining/transitionDuration:0))*width:0;
          ctx.translate(width/2+slideOffset,height/2);ctx.rotate(rotation*Math.PI/180);ctx.scale((editorMirror?-1:1)*zoomScale,zoomScale);
          ctx.filter=editorVisualFilter;
          const viewW=rotation%180===0?width:height,viewH=rotation%180===0?height:width;
          const scale=(cropMode==='contain'?Math.min:Math.max)(viewW/video.videoWidth,viewH/video.videoHeight);
          const drawW=video.videoWidth*scale,drawH=video.videoHeight*scale;
          ctx.drawImage(video,-drawW/2,-drawH/2,drawW,drawH);ctx.restore();
          textLayers.filter(layer=>isTextLayerVisible(layer,activeExportClipId,video.currentTime)).forEach(layer=>{
            ctx.save();ctx.filter='none';ctx.fillStyle=layer.color||'#ffffff';ctx.textAlign='center';ctx.textBaseline='middle';
            ctx.font='800 54px system-ui, sans-serif';ctx.shadowColor='rgba(0,0,0,.9)';ctx.shadowBlur=10;ctx.shadowOffsetY=3;
            const wrapped=[];let line='';
            layer.text.split(/\s+/).forEach(word=>{const candidate=line?line+' '+word:word;if(ctx.measureText(candidate).width>width*.82&&line){wrapped.push(line);line=word;}else line=candidate;});
            if(line)wrapped.push(line);
            const lineHeight=64,totalHeight=wrapped.length*lineHeight;
            const y=layer.position==='top'?height*.16+totalHeight/2:layer.position==='bottom'?height*.84-totalHeight/2:height/2;
            const motion=getTextKeyframeValues(layer,video.currentTime);
            ctx.globalAlpha=motion.opacity;ctx.translate(width/2+motion.x*width/100,y+motion.y*height/100);ctx.scale(motion.scale,motion.scale);
            wrapped.forEach((value,index)=>ctx.fillText(value,0,(index-(wrapped.length-1)/2)*lineHeight,width*.84));
            ctx.restore();
          });
          stickerLayers.filter(layer=>isOverlayVisible(layer,activeExportClipId,video.currentTime)).forEach(layer=>{
            const motion=getStickerKeyframeValues(layer,video.currentTime);
            ctx.save();ctx.filter='none';ctx.globalAlpha=motion.opacity;ctx.textAlign='center';ctx.textBaseline='middle';
            ctx.font=`${motion.size*1.25}px system-ui, sans-serif`;
            ctx.translate(width*motion.x/100,height*motion.y/100);ctx.rotate(motion.rotation*Math.PI/180);
            ctx.fillText(layer.emoji,0,0);ctx.restore();
          });
          if(transitionDuration>0&&transitionStyle==='fade'&&activeExportJob){
            const blackOpacity=1-fadeProgress;
            if(blackOpacity>0){ctx.save();ctx.fillStyle=`rgba(0,0,0,${blackOpacity})`;ctx.fillRect(0,0,width,height);ctx.restore();}
          }
        }
        if(recorder.state==='recording')raf=requestAnimationFrame(drawFrame);
      };
      recorder.start(250);raf=requestAnimationFrame(drawFrame);
      if(musicElement)await musicElement.play();
      exportTimer=setTimeout(()=>{if(recorder.state==='recording'){video.pause();recorder.stop();}},180000);
      for(let index=0;index<exportJobs.length;index++){
        const job=exportJobs[index];
        activeExportJob=job;
        activeExportClipId=job.clip.id;
        if(index>0&&exportJobs[index-1].clip.id!==job.clip.id)await loadSource(job.clip);
        video.playbackRate=playbackSpeed;
        await seekTo(job.start);
        await video.play();
        await new Promise((resolve,reject)=>{
          const check=()=>{if(video.currentTime>=job.end-0.035||video.ended){cleanup();video.pause();resolve();}};
          const failed=()=>{cleanup();reject(new Error('Playback stopped before a clip could be exported.'));};
          const cleanup=()=>{video.removeEventListener('timeupdate',check);video.removeEventListener('error',failed);};
          video.addEventListener('timeupdate',check);video.addEventListener('error',failed);check();
        });
        completedOutputDuration+=(job.end-job.start)/playbackSpeed;
      }
      if(recorder.state==='recording')recorder.stop();
      const blob=await finished;
      if(!blob.size)throw new Error('The edited Reel is empty. Try another clip.');
      const baseName=(sources.length>1?'wisal-montage':file.name.slice(0,file.name.lastIndexOf('.')>0?file.name.lastIndexOf('.'):file.name.length));
      return new File([blob],baseName+'-edited.webm',{type:blob.type||'video/webm'});
    } finally {
      clearTimeout(exportTimer);cancelAnimationFrame(raf);video.pause();musicElement?.pause();
      sourceStream?.getTracks().forEach(track=>track.stop());musicStream?.getTracks().forEach(track=>track.stop());outputStream?.getTracks().forEach(track=>track.stop());
      try{await audioContext?.close();}catch(error){}
      if(musicElement?.src)URL.revokeObjectURL(musicElement.src);
      sourceUrls.forEach(url=>URL.revokeObjectURL(url));
      video.removeAttribute('src');video.load();
    }
  }

  function splitActiveSegment() {
    const video=creatorVideoRef.current;
    const point=video?.currentTime??playhead;
    const segment=clipSegments.find(item=>item.id===activeSegmentId);
    if(!segment||point<=segment.start+0.15||point>=segment.end-0.15){onMessage('Move the playhead inside the selected clip before splitting.');return;}
    rememberEditorChange();
    const left={...segment,end:point};
    const right={id:Date.now(),start:point,end:segment.end};
    setClipSegments(items=>items.flatMap(item=>item.id===segment.id?[left,right]:[item]));
    setActiveSegmentId(right.id);
    setEditorTool('trim');
  }

  function removeActiveSegment() {
    if(clipSegments.length<=1){onMessage('Keep at least one video segment.');return;}
    rememberEditorChange();
    const remaining=clipSegments.filter(item=>item.id!==activeSegmentId);
    setClipSegments(remaining);
    setActiveSegmentId(remaining[0]?.id??null);
    if(remaining[0]&&creatorVideoRef.current){creatorVideoRef.current.currentTime=remaining[0].start;setPlayhead(remaining[0].start);}
  }

  async function publishReel(e) {
    e.preventDefault();
    if(!session?.user){onRequireAuth();return;}
    if(!videoFile){onMessage('Choose a video first.');return;}
    if(!['video/mp4','video/webm','video/quicktime'].includes(videoFile.type)){onMessage('Supported formats: MP4, WebM and MOV.');return;}
    if(videoFile.size>200*1024*1024){onMessage('Video exceeds the 200 MB limit.');return;}
    if(!videoDuration){onMessage('Wait for the video preview to finish loading.');return;}
    setUploading(true);
    let path=null;
    try {
      const finalVideo=await prepareReelVideo(videoFile);
      if(finalVideo.size>200*1024*1024) throw new Error('Edited Reel exceeds the 200 MB limit.');
      const safeName=finalVideo.name.replace(/[^a-zA-Z0-9._-]/g,'_');
      path=session.user.id+'/'+Date.now()+'-'+safeName;
      const {error:uploadError}=await supabase.storage.from('reels').upload(path,finalVideo,{contentType:finalVideo.type,upsert:false});
      if(uploadError) throw uploadError;
      const {data:{publicUrl}}=supabase.storage.from('reels').getPublicUrl(path);
      const {error:insertError}=await supabase.from('reels').insert({user_id:session.user.id,video_url:publicUrl,caption:caption.trim()});
      if(insertError){await supabase.storage.from('reels').remove([path]);throw insertError;}
      setCaption('');setVideoFile(null);setTimelineClips([]);setActiveTimelineClipId(null);setVideoDuration(0);setTrimStart(0);setTrimEnd(0);setShowUpload(false);if(musicPreviewUrl)URL.revokeObjectURL(musicPreviewUrl);setMusicPreviewUrl('');setMusicFile(null);setPlayhead(0);
      const input=document.getElementById('wisal-reel-file');if(input)input.value='';
      onMessage('Reel published successfully.');
      await loadReels();
    } catch(error) { if(path) await supabase.storage.from('reels').remove([path]); onMessage('Could not publish video: '+(error.message||'Unknown error')); }
    finally {setUploading(false);}
  }

  async function toggleReelLike(reel) {
    if(!session?.user){onRequireAuth();return;}
    const liked=reel.reel_likes?.some(item=>item.user_id===session.user.id);
    setBusyLike(v=>({...v,[reel.id]:true}));
    try {
      const result=liked
        ? await supabase.from('reel_likes').delete().eq('reel_id',reel.id).eq('user_id',session.user.id)
        : await supabase.from('reel_likes').insert({reel_id:reel.id,user_id:session.user.id});
      if(result.error) throw result.error;
      await loadReels();
    } catch(error) {
      onMessage('Could not update like: '+(error.message||'Please try again.'));
    } finally {
      setBusyLike(v=>({...v,[reel.id]:false}));
    }
  }

  async function addReelComment(reel) {
    if(!session?.user){onRequireAuth();return;}
    const content=(commentText[reel.id]||'').trim();
    if(!content)return;
    try {
      const {error}=await supabase.from('reel_comments').insert({reel_id:reel.id,user_id:session.user.id,content});
      if(error) throw error;
      setCommentText(v=>({...v,[reel.id]:''}));
      await loadReels();
    } catch(error) {
      onMessage('Could not send comment: '+(error.message||'Please try again.'));
    }
  }

  return <section className="reels-page">
    <div className="reels-heading"><span className="reels-tab active">For You</span><span className="reels-live-mark">WISAL</span></div>
    {session?.user&&<div className="reel-create-wrap"><button type="button" className="btn btn-primary" onClick={()=>setShowUpload(v=>!v)}>{showUpload?'Close creator':'＋ Create Reel'}</button>{showUpload&&<form className="reel-upload-card reel-creator tiktok-editor" onSubmit={publishReel}>
      <header className="tiktok-editor-top">
        <button type="button" aria-label="Close editor" onClick={()=>setShowUpload(false)}>×</button>
        <b>Edit video</b>
        <div className="editor-history-actions">
          <button type="button" aria-label="Undo" title="Undo" disabled={!editorUndoRef.current.length} onClick={undoEditorChange}>↶</button>
          <button type="button" aria-label="Redo" title="Redo" disabled={!editorRedoRef.current.length} onClick={redoEditorChange}>↷</button>
          <button type="button" className="tiktok-next" disabled={!videoFile||!videoDuration} onClick={()=>{editorUndoRef.current=[];editorRedoRef.current=[];setEditorHistoryVersion(v=>v+1);resetEditor()}}>Reset</button>
        </div>
      </header>
      {!videoFile
        ? <button type="button" className="creator-picker tiktok-picker" onClick={()=>videoInputRef.current?.click()}><span>＋</span><b>Add videos</b><small>Select one or more clips from your gallery</small></button>
        : <div className="tiktok-workspace">
            <div className="tiktok-preview-column">
              {timelineClips.length>0&&<div className="multi-clip-strip"><div className="multi-clip-heading"><b>Media library · {timelineClips.length}</b><button type="button" onClick={()=>videoInputRef.current?.click()}>＋ Add clips</button></div>{timelineClips.map((clip,index)=><div className={'multi-clip-item '+(clip.id===activeTimelineClipId?'active':'')} key={clip.id}><div className="multi-clip-row" draggable onDragStart={e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',clip.id)}} onDragOver={e=>e.preventDefault()} onDrop={e=>dropTimelineClip(clip.id,e)}><span className="multi-clip-drag" aria-hidden="true">⠿</span><button type="button" className="multi-clip-select" onClick={()=>selectTimelineClip(clip)}><b>{index+1}. {clip.file.name}</b><small>{clip.duration.toFixed(1)}s</small></button><button type="button" aria-label={'Move '+clip.file.name+' earlier'} disabled={index===0} onClick={()=>reorderTimelineClip(index,-1)}>↑</button><button type="button" aria-label={'Move '+clip.file.name+' later'} disabled={index===timelineClips.length-1} onClick={()=>reorderTimelineClip(index,1)}>↓</button><button type="button" aria-label={'Remove '+clip.file.name} onClick={()=>deleteTimelineClip(clip.id)}>×</button></div><div className="multi-clip-trim"><label><span>IN <b>{clip.trimStart.toFixed(1)}s</b></span><input aria-label={'Trim start for '+clip.file.name} type="range" min="0" max={Math.max(0,clip.trimEnd-.15)} step=".1" value={clip.trimStart} onPointerDown={rememberEditorChange} onKeyDown={rememberEditorChange} onChange={e=>{const nextStart=Math.min(Number(e.target.value),clip.trimEnd-.15);setTimelineClips(items=>updateTimelineClipTrim(items,clip.id,nextStart,clip.trimEnd));if(clip.id===activeTimelineClipId)setTrimStart(nextStart)}}/></label><label><span>OUT <b>{clip.trimEnd.toFixed(1)}s</b></span><input aria-label={'Trim end for '+clip.file.name} type="range" min={Math.min(clip.duration,clip.trimStart+.15)} max={clip.duration} step=".1" value={clip.trimEnd} onPointerDown={rememberEditorChange} onKeyDown={rememberEditorChange} onChange={e=>{const nextEnd=Math.max(Number(e.target.value),clip.trimStart+.15);setTimelineClips(items=>updateTimelineClipTrim(items,clip.id,clip.trimStart,nextEnd));if(clip.id===activeTimelineClipId)setTrimEnd(nextEnd)}}/></label><small className="multi-clip-trim-duration">{(clip.trimEnd-clip.trimStart).toFixed(1)}s selected</small></div></div>)}</div>}
              <div className="editor-preview-stage">
                <video ref={creatorVideoRef} src={videoPreviewUrl} controls playsInline preload="metadata"
                  style={{filter:editorVisualFilter,objectFit:cropMode,transform:`rotate(${editorRotation}deg) scaleX(${editorMirror?-1:1})`}}
                  onLoadedMetadata={e=>{const duration=e.currentTarget.duration||0;setVideoDuration(duration);setTrimStart(0);setTrimEnd(duration);setClipSegments([{id:1,start:0,end:duration}]);setActiveSegmentId(1);e.currentTarget.playbackRate=playbackSpeed;e.currentTarget.volume=videoVolume}}
                  onTimeUpdate={e=>setPlayhead(e.currentTarget.currentTime)}
                  onPlay={()=>setEditorPlaying(true)} onPause={()=>setEditorPlaying(false)}/>
                {textLayers.filter(layer=>isTextLayerVisible(layer,activeTimelineClipId||'single',playhead)).map(layer=>{const motion=getTextKeyframeValues(layer,playhead);return <div key={layer.id} className={'editor-text-overlay position-'+layer.position} style={{color:layer.color,opacity:motion.opacity,transform:'translate('+motion.x+'%, '+(motion.y+(layer.position==='center'?-50:0))+'%) scale('+motion.scale+')'}}>{layer.text}</div>})}{stickerLayers.filter(layer=>isOverlayVisible(layer,activeTimelineClipId||'single',playhead)).map(layer=>{const motion=getStickerKeyframeValues(layer,playhead);return <div key={layer.id} className="editor-sticker-overlay" style={{left:motion.x+'%',top:motion.y+'%',fontSize:motion.size+'px',opacity:motion.opacity,transform:'translate(-50%,-50%) rotate('+motion.rotation+'deg)'}}>{layer.emoji}</div>})}
              </div>
              <div className="editor-timeline">
                <div className="editor-timeline-head"><b>Timeline</b><span>{Math.max(0,trimEnd-trimStart).toFixed(1)}s</span></div>
                <div className="editor-transport"><button type="button" onClick={toggleEditorPlayback}>{editorPlaying?'Ⅱ Pause':'▶ Play'}</button><button type="button" onClick={()=>{if(creatorVideoRef.current){creatorVideoRef.current.currentTime=trimStart;setPlayhead(trimStart)}}}>↤ Start</button><span>{playhead.toFixed(1)}s / {videoDuration.toFixed(1)}s</span></div>
                <div className="timeline-zoom-control"><span>Timeline zoom</span><input aria-label="Timeline zoom" type="range" min="1" max="3" step=".25" value={timelineZoom} onChange={e=>setTimelineZoom(Number(e.target.value))}/><b>{timelineZoom.toFixed(2)}×</b></div>
                <div className="capcut-track-stack" style={{'--timeline-zoom':timelineZoom}}>
                  <div className="capcut-track-label">VIDEO</div><div className="capcut-segment-track">{(clipSegments.length?clipSegments:[{id:0,start:trimStart,end:trimEnd}]).map((segment,index)=><button type="button" key={segment.id} className={`capcut-video-clip capcut-segment ${activeSegmentId===segment.id?'selected':''}`} onClick={()=>{setActiveSegmentId(segment.id);if(creatorVideoRef.current){creatorVideoRef.current.currentTime=segment.start;setPlayhead(segment.start)}}}>▰ Clip {index+1}<small>{(segment.end-segment.start).toFixed(1)}s</small></button>)}</div>
                  <div className="capcut-track-label">TEXT</div><div className="capcut-segment-track">{textLayers.filter(layer=>!layer.clipId||layer.clipId===activeTimelineClipId).map((layer,index)=><button type="button" key={layer.id} className={"capcut-text-clip capcut-segment "+(activeTextLayerId===layer.id?"selected":"")} onClick={()=>{setActiveTextLayerId(layer.id);setEditorTool("text");if(creatorVideoRef.current){creatorVideoRef.current.currentTime=layer.start;setPlayhead(layer.start)}}}>T {layer.text||("Text "+(index+1))}<small>{layer.start.toFixed(1)}–{layer.end.toFixed(1)}s</small></button>)}<button type="button" className="capcut-text-clip" onClick={addTextLayer}>＋ Add</button></div>
                  <div className="capcut-track-label">STICKERS</div><div className="capcut-segment-track">{stickerLayers.filter(layer=>!layer.clipId||layer.clipId===activeTimelineClipId).map((layer,index)=><button type="button" key={layer.id} className={"capcut-text-clip capcut-segment "+(activeStickerId===layer.id?"selected":"")} onClick={()=>{setActiveStickerId(layer.id);setEditorTool('stickers');if(creatorVideoRef.current){creatorVideoRef.current.currentTime=layer.start;setPlayhead(layer.start)}}}>{layer.emoji} Sticker {index+1}<small>{layer.start.toFixed(1)}–{layer.end.toFixed(1)}s</small></button>)}<button type="button" className="capcut-text-clip" onClick={()=>setEditorTool('stickers')}>＋ Add</button></div>
                  <div className="capcut-track-label">AUDIO</div><button type="button" className="capcut-audio-clip" onClick={()=>musicFile?setEditorTool('sound'):audioInputRef.current?.click()}>{musicFile?`♫ ${musicFile.name}`:'+ Add music track'}</button>
                </div>
                <label className="capcut-playhead">Playhead <input type="range" min={trimStart} max={Math.max(trimStart+.1,trimEnd)} step=".1" value={Math.min(playhead,Math.max(trimStart,trimEnd))} onChange={e=>{const value=Number(e.target.value);setPlayhead(value);if(creatorVideoRef.current)creatorVideoRef.current.currentTime=value}}/></label>
                <div className="editor-trim-control">
                  <label>IN <b>{trimStart.toFixed(1)}s</b><input type="range" min="0" max={Math.max(videoDuration,.1)} step=".1" value={Math.min(trimStart,Math.max(videoDuration,0))} onChange={e=>{rememberEditorChange();setTrimStart(Math.min(Number(e.target.value),Math.max(0,trimEnd-.2)))}}/></label>
                  <label>OUT <b>{trimEnd.toFixed(1)}s</b><input type="range" min=".1" max={Math.max(videoDuration,.1)} step=".1" value={Math.min(trimEnd,Math.max(videoDuration,.1))} onChange={e=>{rememberEditorChange();setTrimEnd(Math.max(Number(e.target.value),trimStart+.2))}}/></label>
                </div>
              </div>
            </div>
            <div className="tiktok-tool-rail" aria-label="Video editing tools">
              <button type="button" title="Trim and split" className={editorTool==='trim'?'active':''} aria-pressed={editorTool==='trim'} onClick={()=>setEditorTool('trim')}><span>✂</span><small>Trim</small></button>
              <button type="button" title="Add text" className={editorTool==='text'?'active':''} aria-pressed={editorTool==='text'} onClick={()=>setEditorTool('text')}><span>T</span><small>Text</small></button>
              <button type="button" title="Stickers and overlays" className={editorTool==='stickers'?'active':''} aria-pressed={editorTool==='stickers'} onClick={()=>setEditorTool('stickers')}><span>★</span><small>Stickers</small></button>
              <button type="button" title="Automatic captions" className={editorTool==='captions'?'active':''} aria-pressed={editorTool==='captions'} onClick={()=>setEditorTool('captions')}><span>CC</span><small>Captions</small></button>
              <button type="button" title="Audio and music" className={editorTool==='sound'?'active':''} aria-pressed={editorTool==='sound'} onClick={()=>setEditorTool('sound')}><span>♫</span><small>Audio</small></button>
              <button type="button" title="Color filters" className={editorTool==='filters'?'active':''} aria-pressed={editorTool==='filters'} onClick={()=>setEditorTool('filters')}><span>◐</span><small>Filters</small></button>
              <button type="button" title="Playback speed" className={editorTool==='speed'?'active':''} aria-pressed={editorTool==='speed'} onClick={()=>setEditorTool('speed')}><span>↗</span><small>Speed</small></button>
              <button type="button" title="Crop and fit" className={editorTool==='crop'?'active':''} aria-pressed={editorTool==='crop'} onClick={()=>setEditorTool('crop')}><span>▣</span><small>Crop</small></button>
              <button type="button" title="Transitions" className={editorTool==='transitions'?'active':''} aria-pressed={editorTool==='transitions'} onClick={()=>setEditorTool('transitions')}><span>◫</span><small>Transition</small></button>
              <button type="button" title="Rotate and mirror" className={editorTool==='transform'?'active':''} aria-pressed={editorTool==='transform'} onClick={()=>setEditorTool('transform')}><span>⤾</span><small>Adjust</small></button>
            </div>
          </div>}
      {videoFile&&<div className="tiktok-tool-panel">
        {editorTool==='transitions'&&<div className="editor-tool-content"><b>Transitions</b><p>Choose an effect applied at the beginning and end of every kept segment. The selected effect is included in the exported video.</p><div className="editor-choice-row">{[['fade','Fade'],['zoom','Zoom'],['slide','Slide']].map(([value,label])=><button type="button" key={value} className={transitionStyle===value?'selected':''} aria-pressed={transitionStyle===value} onClick={()=>setTransitionStyle(value)}>{label}</button>)}</div><div className="editor-choice-row">{[[0,'Off'],[0.2,'Quick'],[0.35,'Smooth'],[0.6,'Slow']].map(([value,label])=><button type="button" key={value} className={transitionDuration===value?'selected':''} aria-pressed={transitionDuration===value} onClick={()=>setTransitionDuration(value)}>{label}</button>)}</div><small>{transitionDuration===0?'Transitions are disabled.':`${transitionStyle} · ${transitionDuration.toFixed(2)}s at the start and end of each kept segment.`}</small></div>}
        {editorTool==='captions'&&<div className="editor-tool-content auto-caption-panel"><b>AI Auto Captions</b><p>Whisper converts speech in the selected clip into editable, timed text layers.</p><button type="button" disabled={captionBusy} onClick={generateAutoCaptions}>{captionBusy?'Transcribing…':'✦ Generate captions'}</button>{captionStatus&&<small role="status">{captionStatus}</small>}<small>Supports clips up to 25 MB. Captions are added to the current clip only.</small></div>}
        {editorTool==='trim'&&<div className="editor-tool-content"><b>Clip editing</b><p>Split the selected clip at the playhead, then select and remove unwanted segments. Kept segments export in timeline order.</p><div className="editor-choice-row"><button type="button" onClick={splitActiveSegment}>✂ Split at playhead</button><button type="button" onClick={removeActiveSegment} disabled={clipSegments.length<=1}>Delete selected clip</button><button type="button" onClick={()=>{rememberEditorChange();setClipSegments([{id:1,start:0,end:videoDuration}]);setActiveSegmentId(1);setTrimStart(0);setTrimEnd(videoDuration)}}>Reset cuts</button></div><small>{clipSegments.length||1} segment(s) · selected {Math.max(0,(clipSegments.find(item=>item.id===activeSegmentId)?.end||trimEnd)-(clipSegments.find(item=>item.id===activeSegmentId)?.start||trimStart)).toFixed(1)}s</small></div>}
        {editorTool==='text'&&<div className="editor-tool-content"><b>Text layers</b><div className="editor-choice-row"><button type="button" onClick={addTextLayer}>＋ Add text layer</button><button type="button" disabled={!textLayers.length} onClick={()=>{rememberEditorChange();setTextLayers(items=>items.filter(layer=>layer.id!==activeTextLayerId));setActiveTextLayerId(textLayers.find(layer=>layer.id!==activeTextLayerId)?.id??null)}}>Delete selected</button></div>{textLayers.length===0?<small>Add a layer to place text on your video.</small>:<><div className="editor-choice-row">{textLayers.map((layer,index)=><button type="button" key={layer.id} className={activeTextLayerId===layer.id?'selected':''} onClick={()=>setActiveTextLayerId(layer.id)}>Layer {index+1}</button>)}</div>{(()=>{const layer=textLayers.find(item=>item.id===activeTextLayerId)||textLayers[0];return <><textarea aria-label={"Text for layer "+(textLayers.findIndex(item=>item.id===layer.id)+1)} value={layer.text} onChange={e=>updateTextLayer(layer.id,{text:e.target.value})} maxLength="90" placeholder="Type text for this layer…"/><label className="editor-volume">Start <b>{layer.start.toFixed(1)}s</b><input type="range" min="0" max={Math.max(.1,videoDuration)} step=".1" value={Math.min(layer.start,videoDuration)} onChange={e=>updateTextLayer(layer.id,{start:Math.min(Number(e.target.value),Math.max(0,layer.end-.2))})}/></label><label className="editor-volume">End <b>{layer.end.toFixed(1)}s</b><input type="range" min=".1" max={Math.max(.1,videoDuration)} step=".1" value={Math.min(layer.end,Math.max(.1,videoDuration))} onChange={e=>updateTextLayer(layer.id,{end:Math.max(Number(e.target.value),layer.start+.2)})}/></label><div className="editor-choice-row">{[['center','Center'],['top','Top'],['bottom','Bottom']].map(([value,label])=><button type="button" key={value} className={layer.position===value?'selected':''} onClick={()=>updateTextLayer(layer.id,{position:value})}>{label}</button>)}{[['#ffffff','White'],['#ffe66d','Yellow'],['#ff6b8a','Pink']].map(([value,label])=><button type="button" key={value} className={layer.color===value?'selected':''} onClick={()=>updateTextLayer(layer.id,{color:value})}>{label}</button>)}</div><div className="editor-keyframe-head"><b>Animation · Keyframes</b><button type="button" onClick={()=>addTextKeyframe(layer)}>◆ Add keyframe</button></div><div className="editor-keyframe-controls">{[['x','Horizontal',-45,45,1],['y','Vertical',-45,45,1],['scale','Scale',0.4,2.5,0.05],['opacity','Opacity',0,1,0.05]].map(([key,label,min,max,step])=>{const values=getTextKeyframeValues(layer,playhead);return <label key={key}>{label}<b>{values[key].toFixed(2)}</b><input type="range" min={min} max={max} step={step} value={values[key]} onChange={e=>updateActiveTextKeyframe(layer,{[key]:Number(e.target.value)})}/></label>})}</div><small>{(layer.keyframes||[]).length} keyframe(s) · Move the playhead, add another keyframe, then adjust position, scale or opacity. {keyframeStatus}</small><small>Each layer appears only between its start and end times. Multiple layers can overlap.</small></>})()}</>}</div>}
        {editorTool==='stickers'&&<div className="editor-tool-content"><b>Stickers & Overlays</b><div className="editor-sticker-picker">{['⭐','❤️','🔥','😂','✨','🎉','🌟','💯','👏','☀️','🌈','🎵','🚀','💡','☕','🎬'].map((emoji,index)=><button type="button" key={emoji+index} onClick={()=>addSticker(emoji)}>{emoji}</button>)}</div>{stickerLayers.length===0?<small>Choose a sticker to add it to the current video time.</small>:<><div className="editor-choice-row">{stickerLayers.map((layer,index)=><button type="button" key={layer.id} className={activeStickerId===layer.id?'selected':''} onClick={()=>{setActiveStickerId(layer.id);if(creatorVideoRef.current){creatorVideoRef.current.currentTime=layer.start;setPlayhead(layer.start)}}}>{layer.emoji} Sticker {index+1}</button>)}</div>{(()=>{const layer=stickerLayers.find(item=>item.id===activeStickerId)||stickerLayers[stickerLayers.length-1];return <><div className="editor-choice-row"><button type="button" onClick={()=>updateSticker(layer.id,{start:Math.max(0,playhead)})}>Set start to playhead</button><button type="button" onClick={()=>updateSticker(layer.id,{end:Math.max(playhead+.2,layer.start+.2)})}>Set end to playhead</button><button type="button" onClick={()=>{rememberEditorChange();setStickerLayers(items=>items.filter(item=>item.id!==layer.id));setActiveStickerId(null)}}>Delete sticker</button></div><div className="editor-keyframe-head"><b>Sticker motion · Keyframes</b><button type="button" onClick={()=>addStickerKeyframe(layer)}>◆ Add keyframe</button></div><div className="editor-keyframe-controls">{[['x','Horizontal',0,100,1,'%'],['y','Vertical',0,100,1,'%'],['size','Size',24,180,2,'px'],['rotation','Rotation',-180,180,5,'°'],['opacity','Opacity',0,1,0.05,'']].map(([key,label,min,max,step,unit])=>{const values=getStickerKeyframeValues(layer,playhead);return <label key={key}>{label}<b>{values[key].toFixed(key==='opacity'?2:0)}{unit}</b><input type="range" min={min} max={max} step={step} value={values[key]} onChange={e=>updateActiveStickerKeyframe(layer,{[key]:Number(e.target.value)})}/></label>})}</div><small>{(layer.keyframes||[]).length} keyframe(s) · Move the playhead and adjust the sticker to create motion. {keyframeStatus}</small><label className="editor-volume">Start <b>{layer.start.toFixed(1)}s</b><input type="range" min="0" max={Math.max(.1,videoDuration)} step=".1" value={Math.min(layer.start,videoDuration)} onChange={e=>updateSticker(layer.id,{start:Number(e.target.value)})}/></label><label className="editor-volume">End <b>{layer.end.toFixed(1)}s</b><input type="range" min=".1" max={Math.max(.1,videoDuration)} step=".1" value={Math.min(layer.end,Math.max(.1,videoDuration))} onChange={e=>updateSticker(layer.id,{end:Math.max(Number(e.target.value),layer.start+.2)})}/></label></>})()}</>}</div>}
        {editorTool==='filters'&&<div className="editor-tool-content"><b>Filters</b><div className="editor-choice-row">{Object.keys(editorFilters).map(name=><button type="button" className={selectedFilter===name?'selected':''} onClick={()=>setSelectedFilter(name)}>{name[0].toUpperCase()+name.slice(1)}</button>)}</div></div>}
        {editorTool==='speed'&&<div className="editor-tool-content"><b>Playback speed</b><div className="editor-choice-row">{[.5,.75,1,1.5,2].map(value=><button type="button" className={playbackSpeed===value?'selected':''} onClick={()=>{setPlaybackSpeed(value);if(creatorVideoRef.current)creatorVideoRef.current.playbackRate=value}}>{value}×</button>)}</div><small>Speed change is applied when the edited video is exported.</small></div>}
        {editorTool==='crop'&&<div className="editor-tool-content"><b>Frame</b><div className="editor-choice-row"><button type="button" className={cropMode==='cover'?'selected':''} onClick={()=>setCropMode('cover')}>Fill</button><button type="button" className={cropMode==='contain'?'selected':''} onClick={()=>setCropMode('contain')}>Fit</button></div><small>Preview framing control.</small></div>}
        {editorTool==='sound'&&<div className="editor-tool-content"><b>Audio mixer</b><label className="editor-volume">Original audio <b>{Math.round(videoVolume*100)}%</b><input type="range" min="0" max="1" step=".05" value={videoVolume} onChange={e=>{const value=Number(e.target.value);setVideoVolume(value);if(creatorVideoRef.current)creatorVideoRef.current.volume=value}}/></label><div className="editor-audio-fades"><label>Clip fade in <b>{videoFadeIn.toFixed(1)}s</b><input type="range" min="0" max="3" step=".1" value={videoFadeIn} onChange={e=>setVideoFadeIn(Number(e.target.value))}/></label><label>Clip fade out <b>{videoFadeOut.toFixed(1)}s</b><input type="range" min="0" max="3" step=".1" value={videoFadeOut} onChange={e=>setVideoFadeOut(Number(e.target.value))}/></label></div><div className="editor-choice-row"><button type="button" onClick={()=>{setVideoVolume(0);if(creatorVideoRef.current)creatorVideoRef.current.volume=0}}>Mute clip</button><button type="button" onClick={()=>{setVideoVolume(1);if(creatorVideoRef.current)creatorVideoRef.current.volume=1}}>Restore audio</button><button type="button" onClick={()=>audioInputRef.current?.click()}>＋ Add music</button></div>{musicFile&&<><small>Track: {musicFile.name}</small><label className="editor-volume">Music volume <b>{Math.round(musicVolume*100)}%</b><input type="range" min="0" max="1" step=".05" value={musicVolume} onChange={e=>setMusicVolume(Number(e.target.value))}/></label><div className="editor-audio-fades"><label>Music fade in <b>{musicFadeIn.toFixed(1)}s</b><input type="range" min="0" max="5" step=".1" value={musicFadeIn} onChange={e=>setMusicFadeIn(Number(e.target.value))}/></label><label>Music fade out <b>{musicFadeOut.toFixed(1)}s</b><input type="range" min="0" max="5" step=".1" value={musicFadeOut} onChange={e=>setMusicFadeOut(Number(e.target.value))}/></label></div><audio controls src={musicPreviewUrl}/><button type="button" onClick={()=>{URL.revokeObjectURL(musicPreviewUrl);setMusicPreviewUrl('');setMusicFile(null);setMusicFadeIn(0);setMusicFadeOut(0)}}>Remove music track</button></>}<small>Audio fades and mixing are rendered into the exported video using Web Audio. Fade controls require a browser with Web Audio support.</small></div>}
        {editorTool==='transform'&&<div className="editor-tool-content"><b>Adjust & framing</b><p>Fine-tune the image. These color values are applied to the live preview and final export.</p><div className="editor-look-presets" aria-label="Color look presets">
          <button type="button" className={selectedFilter==='none'?'selected':''} onClick={()=>{setSelectedFilter('none');setColorAdjustments({brightness:1,contrast:1,saturation:1,warmth:0})}}>Natural</button>
          <button type="button" className={selectedFilter==='vivid'?'selected':''} onClick={()=>{setSelectedFilter('vivid');setColorAdjustments({brightness:1.02,contrast:1.08,saturation:1.08,warmth:0})}}>Vivid</button>
          <button type="button" className={selectedFilter==='warm'?'selected':''} onClick={()=>{setSelectedFilter('warm');setColorAdjustments({brightness:1.02,contrast:1,saturation:1.05,warmth:0.08})}}>Warm</button>
          <button type="button" className={selectedFilter==='cinema'?'selected':''} onClick={()=>{setSelectedFilter('cinema');setColorAdjustments({brightness:1,contrast:1.08,saturation:0.95,warmth:0})}}>Cinema</button>
          <button type="button" className={selectedFilter==='mono'?'selected':''} onClick={()=>{setSelectedFilter('mono');setColorAdjustments({brightness:1,contrast:1.05,saturation:0,warmth:0})}}>B&W</button>
        </div>
        <div className="editor-quick-adjust" aria-label="Quick color adjustment buttons">
          <button type="button" onClick={()=>setColorAdjustments(v=>({...v,brightness:Math.min(1.5,Number((v.brightness+.1).toFixed(2)))}))}>☀ Brighten +</button>
          <button type="button" onClick={()=>setColorAdjustments(v=>({...v,brightness:Math.max(.5,Number((v.brightness-.1).toFixed(2)))}))}>☾ Darken −</button>
          <button type="button" onClick={()=>setColorAdjustments(v=>({...v,contrast:Math.min(1.5,Number((v.contrast+.1).toFixed(2)))}))}>◧ Contrast +</button>
          <button type="button" onClick={()=>setColorAdjustments(v=>({...v,contrast:Math.max(.5,Number((v.contrast-.1).toFixed(2)))}))}>◨ Contrast −</button>
          <button type="button" onClick={()=>setColorAdjustments(v=>({...v,saturation:Math.min(2,Number((v.saturation+.15).toFixed(2)))}))}>✦ Color +</button>
          <button type="button" onClick={()=>setColorAdjustments(v=>({...v,saturation:Math.max(0,Number((v.saturation-.15).toFixed(2)))}))}>◌ Color −</button>
          <button type="button" onClick={()=>setColorAdjustments(v=>({...v,warmth:Math.min(.6,Number((v.warmth+.05).toFixed(2)))}))}>♨ Warmer</button>
          <button type="button" onClick={()=>setColorAdjustments(v=>({...v,warmth:Math.max(0,Number((v.warmth-.05).toFixed(2)))}))}>❄ Cooler</button>
        </div><label className="editor-volume">Brightness <b>{Math.round(colorAdjustments.brightness*100)}%</b><input type="range" min="0.5" max="1.5" step="0.05" value={colorAdjustments.brightness} onChange={e=>setColorAdjustments(v=>({...v,brightness:Number(e.target.value)}))}/></label><label className="editor-volume">Contrast <b>{Math.round(colorAdjustments.contrast*100)}%</b><input type="range" min="0.5" max="1.5" step="0.05" value={colorAdjustments.contrast} onChange={e=>setColorAdjustments(v=>({...v,contrast:Number(e.target.value)}))}/></label><label className="editor-volume">Saturation <b>{Math.round(colorAdjustments.saturation*100)}%</b><input type="range" min="0" max="2" step="0.05" value={colorAdjustments.saturation} onChange={e=>setColorAdjustments(v=>({...v,saturation:Number(e.target.value)}))}/></label><label className="editor-volume">Warmth <b>{Math.round(colorAdjustments.warmth*100)}%</b><input type="range" min="0" max="0.6" step="0.02" value={colorAdjustments.warmth} onChange={e=>setColorAdjustments(v=>({...v,warmth:Number(e.target.value)}))}/></label><div className="editor-choice-row"><button type="button" onClick={()=>setColorAdjustments({brightness:1,contrast:1,saturation:1,warmth:0})}>Reset color</button><button type="button" onClick={()=>setEditorRotation(v=>(v+270)%360)}>↶ Rotate left</button><button type="button" onClick={()=>setEditorRotation(v=>(v+90)%360)}>↷ Rotate right</button><button type="button" className={editorMirror?'selected':''} onClick={()=>setEditorMirror(v=>!v)}>⇋ Mirror</button></div><div className="editor-choice-row"><button type="button" className={cropMode==='cover'?'selected':''} onClick={()=>setCropMode('cover')}>Fill 9:16</button><button type="button" className={cropMode==='contain'?'selected':''} onClick={()=>setCropMode('contain')}>Fit</button></div><small>Adjustments are included in the rendered video.</small></div>}
        <label className="creator-caption-label">Caption<textarea value={caption} onChange={e=>setCaption(e.target.value)} placeholder="Write a caption… Add hashtags if you like." maxLength="500" rows="2"/></label>
        <div className="creator-caption-count">{caption.length}/500</div>
        <button className="btn btn-primary creator-share" disabled={uploading||!videoDuration||trimEnd<=trimStart}>{uploading?'Sharing your Reel…':'Next · Share Reel'}</button>
      </div>}
      <input ref={audioInputRef} className="creator-hidden-input" type="file" accept="audio/*" onChange={e=>chooseMusic(e.target.files?.[0])}/>
      <input ref={videoInputRef} id="wisal-reel-file" className="creator-hidden-input" type="file" accept="video/*" multiple onChange={e=>{addTimelineVideos(e.target.files);e.target.value=''}}/>
    </form>}</div>}
    {loading?<div className="loading-card"><span className="spinner"/> Loading Reels…</div>:reels.length===0?<div className="empty-state"><strong>No videos yet</strong><p>Be the first to share a short video.</p>{!session?.user&&<button className="btn btn-primary" onClick={onRequireAuth}>Log in to share</button>}</div>:<div className="reels-feed" ref={feedRef}>{reels.map((reel,index)=>{
      const author=reel.profiles?.display_name||reel.profiles?.username||'Wisal member';
      const liked=reel.reel_likes?.some(item=>item.user_id===session?.user?.id);
      return <article className="reel-card" key={reel.id} data-index={index}>
        <video ref={node=>{if(node)videoRefs.current[reel.id]=node;else delete videoRefs.current[reel.id];}} src={reel.video_url} muted={muted} loop playsInline autoPlay={index===0} preload={index===0?"auto":"metadata"} aria-label="Video from Wisal" onClick={e=>{const v=e.currentTarget;if(v.paused)v.play().catch(()=>{});else v.pause();}}/>
        <div className="reel-shade"/>
        <div className="reel-caption"><div className="reel-author-line"><Avatar name={author} url={reel.profiles?.avatar_url} size="sm"/><b>@{reel.profiles?.username||'wisal_member'}</b> </div><p>{reel.caption||' '}</p><small>♪ Original audio · {timeAgo(reel.created_at)}</small></div>
        <div className="reel-actions">
          <button type="button" className="reel-action reel-sound-toggle" onClick={()=>setMuted(v=>!v)}><span>{muted?"♪̸":"♪"}</span><small>{muted?"Sound off":"Sound on"}</small></button>
          <button className={liked?'reel-action selected':'reel-action'} disabled={busyLike[reel.id]} onClick={()=>toggleReelLike(reel)}><Icon name="heart"/><small>{reel.reel_likes?.length||0}</small></button>
          <button className="reel-action" onClick={()=>setOpenComments(openComments===reel.id?null:reel.id)}><Icon name="comment"/><small>{reel.reel_comments?.length||0}</small></button>
          <button className="reel-action" onClick={async()=>{try{await navigator.clipboard.writeText(reel.video_url);onMessage('Video link copied.')}catch{onMessage('Could not copy the link in this browser.')}}}><Icon name="send"/><small>Copy link</small></button>
        </div>
        {openComments===reel.id&&<div className="reel-comments-panel">
          {(reel.reel_comments||[]).map(comment=><p key={comment.id}><b>@{comment.profiles?.username||'Member'}</b> {comment.content}</p>)}
          <div className="comment-input"><input value={commentText[reel.id]||''} onChange={e=>setCommentText(v=>({...v,[reel.id]:e.target.value}))} placeholder="Write a comment…"/><button onClick={()=>addReelComment(reel)}>Send</button></div>
        </div>}
      </article>;
    })}</div>}
  </section>;
}

function ExploreView({people,term,setTerm,onFollow,onChat,loading}) {
 const matches=people.filter(p=>(p.username||'').toLowerCase().includes(term.toLowerCase())||(p.display_name||'').toLowerCase().includes(term.toLowerCase()));
 return <section className="page-panel"><h2>Explore community</h2><input className="page-search" value={term} onChange={e=>setTerm(e.target.value)} placeholder="Search people…" aria-label="Search community members"/>{loading?<div className="loading-card"><span className="spinner"/> Searching people…</div>:matches.length?matches.map(p=><div className="person-row" key={p.id}><Avatar name={p.display_name||p.username} url={p.avatar_url}/><div><b>{p.display_name||p.username}</b><small>@{p.username}</small></div><button onClick={()=>onFollow(p)}>{p.followed?'Unfollow':'Follow'}</button><button onClick={()=>onChat(p)}>Message</button></div>):<div className="empty-state"><strong>No people found</strong><p>Try another name or username.</p></div>}</section>;
}
function NotificationsView({items,unreadCount,onMarkRead}) {
 const labels={like:'liked your post',comment:'commented on your post',follow:'started following you',reel_like:'liked your Reel',reel_comment:'commented on your Reel'};
 return <section className="page-panel"><div className="section-heading"><h2>Notifications</h2>{unreadCount>0&&<button onClick={onMarkRead}>Mark all as read</button>}</div>{items.map(n=><div className={n.read_at?'notification-row':'notification-row unread'} key={n.id}><Avatar name={n.actor?.display_name||n.actor?.username}/><div><b>{n.actor?.display_name||n.actor?.username||'Member'}</b> {labels[n.type]||'interacted with you'}<small>{timeAgo(n.created_at)}</small></div>{!n.read_at&&<i className="notification-unread-dot"/>}</div>)}{!items.length&&<p className="empty-state">No notifications yet.</p>}</section>;
}
function CommunitiesView({data,loading,onRefresh,onJoin,onRequireAuth,session}) {
 const [term,setTerm]=useState('');
 const communities=data?.communities||[];
 const visible=communities.filter(item=>(item.name||'').toLowerCase().includes(term.toLowerCase())||(item.description||'').toLowerCase().includes(term.toLowerCase()));
 return <section className="communities-page">
  <div className="communities-hero"><span className="home-eyebrow">FIND YOUR PEOPLE</span><h1>Communities</h1><p>Discover spaces built around shared interests and conversations.</p><button type="button" className="btn btn-primary" onClick={()=>session?onRefresh():onRequireAuth()} disabled={loading}>{loading?'Refreshing…':'Refresh suggestions'}</button></div>
  {!session?<div className="communities-empty"><h3>Join the conversation</h3><p>Log in to discover communities and join the ones that interest you.</p><button type="button" className="btn btn-primary" onClick={onRequireAuth}>Log in</button></div>:<>
   <div className="communities-toolbar"><div><h2>Suggested communities</h2><span>{communities.length} suggestions</span></div><input value={term} onChange={e=>setTerm(e.target.value)} placeholder="Search communities…" aria-label="Search communities"/></div>
   {loading&&!data?<div className="loading-card">Finding communities…</div>:visible.length?<div className="communities-grid">{visible.map((community,index)=><article className="community-card" key={community.id}><div className="community-card-art"><span>{(community.name||'W').trim().slice(0,1).toUpperCase()}</span><small>WISAL COMMUNITY</small></div><div className="community-card-body"><h3>{community.name}</h3><p>{community.description||'A space to connect, share and learn together.'}</p>{community.reason&&<small className="community-card-reason">{community.reason}</small>}<button type="button" className="btn btn-primary" onClick={()=>onJoin(community)}>Join community</button></div></article>)}</div>:<div className="communities-empty"><h3>{term?'No matching communities':'No suggestions available yet'}</h3><p>{term?'Try a different search term.':'New community suggestions will appear here as they become available.'}</p></div>}
  </>}
 </section>;
}
function RecommendationsPanel({data,loading,onRefresh,onFollow,onOpenProfile,onOpenPost,onJoin}) {
  const [tab,setTab]=useState('posts');
  const tabs=[['posts','Posts'],['people','People'],['communities','Communities']];
  return <section className="recommendations-panel">
    <div className="recommendations-heading"><div><span className="eyebrow">PERSONALIZED DISCOVERY</span><h2>Picked for you <span>✦</span></h2><p>Ideas, people and communities based on what you enjoy.</p></div><button type="button" className="recommendations-refresh" onClick={onRefresh} disabled={loading}>{loading?'Refreshing…':'Refresh'}</button></div>
    <div className="recommendations-tabs">{tabs.map(([id,label])=><button type="button" key={id} className={tab===id?'active':''} onClick={()=>setTab(id)}>{label}{data?.[id]?.length? <span>{data[id].length}</span>:null}</button>)}</div>
    {loading&&!data?<div className="recommendations-loading"><span className="spinner"/> Finding recommendations…</div>:null}
    {!loading&&!data?<div className="recommendations-empty">Your recommendations will appear here.</div>:null}
    {data&&tab==='posts'&&<div className="recommendation-list">{data.posts?.length?data.posts.map(post=><article className="recommendation-post" key={post.id}><div className="recommendation-post-author"><Avatar name={post.profiles?.display_name||post.profiles?.username} url={post.profiles?.avatar_url}/><span><b>{post.profiles?.display_name||post.profiles?.username||'Wisal member'}</b><small>@{post.profiles?.username||'member'}</small></span></div><p>{post.content||'Shared a photo or video'}</p><div className="recommendation-post-footer"><small>{post.reason}</small><button type="button" onClick={()=>onOpenPost(post.id)}>View post</button></div></article>):<div className="recommendations-empty">No matching posts yet. Keep interacting and we’ll learn what you like.</div>}</div>}
    {data&&tab==='people'&&<div className="recommendation-people">{data.people?.length?data.people.map(person=><article className="recommendation-person" key={person.id}><button type="button" className="recommendation-person-main" onClick={()=>onOpenProfile(person.id)}><Avatar name={person.display_name||person.username} url={person.avatar_url} size="lg"/><span><b>{person.display_name||person.username||'Wisal member'}</b><small>@{person.username||'member'}</small><small className="recommendation-reason">{person.reason}</small></span></button><button type="button" className="recommendation-follow" onClick={()=>onFollow(person)}>Follow</button></article>):<div className="recommendations-empty">No new people to suggest right now.</div>}</div>}
    {data&&tab==='communities'&&<div className="recommendation-communities">{data.communities?.length?data.communities.map(community=><article className="recommendation-community" key={community.id}><div className="community-mark">✦</div><div className="recommendation-community-copy"><b>{community.name}</b><p>{community.description}</p><small>{community.reason}</small></div><button type="button" className="recommendation-join" onClick={()=>onJoin(community)}>Join</button></article>):<div className="recommendations-empty">You’ve joined all the suggested communities.</div>}</div>}
    {data&&<div className="recommendations-footnote">{data.source==='huggingface'?'AI matching by Hugging Face':'Smart matching'} · {data.hasInterestHistory?'Learns from your activity':'Suggestions improve as you use Wisal'}</div>}
  </section>;
}

function WisalAIView({session,onRequireAuth}) {
 const [messages,setMessages]=useState([{role:'assistant',content:'Welcome to Wisal AI ✨\nI’m your intelligent companion. How can I help you today?'}]);
 const [draft,setDraft]=useState('');
 const [sending,setSending]=useState(false);
 const [error,setError]=useState('');
 const endRef=useRef(null);
 useEffect(()=>{endRef.current?.scrollIntoView({behavior:'smooth',block:'end'});},[messages,sending]);
 async function sendMessage(e){
  e.preventDefault();
  const text=draft.trim();
  if(!text||sending)return;
  if(!session?.user){onRequireAuth();return;}
  const next=[...messages,{role:'user',content:text}];
  setMessages(next);setDraft('');setError('');setSending(true);
  try{
   const {data,error:invokeError}=await supabase.functions.invoke('wisal-ai',{body:{messages:next.slice(-12).map(m=>({role:m.role,content:m.content}))}});
   if(invokeError)throw invokeError;
   if(data?.error)throw new Error(data.error);
   if(!data?.reply)throw new Error('The assistant returned an empty response.');
   setMessages(current=>[...current,{role:'assistant',content:data.reply}]);
  }catch(err){
   const detail=err?.message||'Could not connect to Wisal AI.';
   setError(detail.includes('Failed to send')||detail.includes('fetch')?'Unable to connect to the assistant. Check your connection and try again.':detail);
  }finally{setSending(false);}
 }
 return <section className="wisal-ai-page">
  <header className="wisal-ai-header"><div className="wisal-ai-mark">✦</div><div><span className="eyebrow">YOUR SMART COMPANION</span><h2>Wisal AI</h2><p>Your intelligent companion on Wisal</p></div><span className="wisal-ai-status"><i/> AI</span></header>
  {!session?.user&&<div className="wisal-ai-login"><b>Sign in to use Wisal AI</b><button className="btn btn-primary" onClick={onRequireAuth}>Log in</button></div>}
  <div className="wisal-ai-chat" aria-live="polite">{messages.map((m,i)=><article key={i} className={'wisal-ai-message '+(m.role==='user'?'mine':'assistant')}><span className="wisal-ai-avatar">{m.role==='user'?'You':'✦'}</span><div><small>{m.role==='user'?'You':'Wisal AI'}</small><p>{m.content}</p></div></article>)}{sending&&<article className="wisal-ai-message assistant"><span className="wisal-ai-avatar">✦</span><div><small>Wisal AI</small><p className="wisal-ai-typing">Thinking<span>…</span></p></div></article>}<div ref={endRef}/></div>
  {error&&<div className="wisal-ai-error" role="alert">{error}</div>}
  <form className="wisal-ai-composer" onSubmit={sendMessage}><textarea aria-label="Message Wisal AI" value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Message Wisal AI…" rows="1" maxLength="4000" disabled={!session?.user||sending}/><button type="submit" disabled={!session?.user||!draft.trim()||sending} aria-label="Send message">➤</button></form>
  <p className="wisal-ai-disclaimer">AI can make mistakes. Please verify important information.</p>
 </section>;
}
function MessagesView({people,conversations,selected,items,draft,setDraft,onSelect,onSend,me,callerName,onIncomingCallChange,onCallUiChange,onCallAccepted}) {
 const [filter,setFilter]=useState('');const [showPeople,setShowPeople]=useState(false);const [listTab,setListTab]=useState('chats');
 const [callMode,setCallMode]=useState(null);const [callStatus,setCallStatus]=useState('');const [incomingCall,setIncomingCall]=useState(null);
 const [localStream,setLocalStream]=useState(null);const [remoteStream,setRemoteStream]=useState(null);
 const [muted,setMuted]=useState(false);const [cameraOn,setCameraOn]=useState(true);
 const pcRef=useRef(null);const localVideoRef=useRef(null);const remoteVideoRef=useRef(null);const pendingIceRef=useRef([]);const callPeerRef=useRef(null);
 const callModeRef=useRef(callMode);const incomingCallRef=useRef(incomingCall);
 callModeRef.current=callMode;incomingCallRef.current=incomingCall;
 async function sendCallSignal(targetId,payload){
   const channel=supabase.channel('wisal-inbox:'+targetId,{config:{private:true}});
   try{
     await new Promise((resolve,reject)=>{
       let settled=false;
       const timeout=setTimeout(()=>{if(!settled){settled=true;reject(new Error('Call signaling timed out. Check your connection and try again.'));}},12000);
       channel.subscribe(status=>{
         if(status==='SUBSCRIBED'&&!settled){settled=true;clearTimeout(timeout);resolve();}
         else if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status)&&!settled){
           settled=true;clearTimeout(timeout);
           reject(new Error('Call signaling connection failed ('+status+'). Check your connection and try again.'));
         }
       });
     });
     const result=await channel.send({type:'broadcast',event:'signal',payload});
     if(result!=='ok')throw new Error('Could not send call signal.');
   }finally{
     await supabase.removeChannel(channel);
   }
 }
 function closeCall(){
   if(pcRef.current){pcRef.current.ontrack=null;pcRef.current.onicecandidate=null;pcRef.current.close();pcRef.current=null;}
   setLocalStream(stream=>{stream?.getTracks().forEach(track=>track.stop());return null;});
   setRemoteStream(stream=>{stream?.getTracks().forEach(track=>track.stop());return null;});
   callModeRef.current=null;incomingCallRef.current=null;callPeerRef.current=null;setCallMode(null);setCallStatus('');setIncomingCall(null);setMuted(false);setCameraOn(true);pendingIceRef.current=[];
 }
 async function getMedia(mode){
   if(!navigator.mediaDevices?.getUserMedia)throw new Error('Your browser does not support calls. Open Wisal using a modern browser over HTTPS.');
   return navigator.mediaDevices.getUserMedia({audio:true,video:mode==='video'?{facingMode:'user'}:false});
 }
 async function makePeer(stream,targetId){
   let iceServers=[{urls:'stun:stun.l.google.com:19302'},{urls:'stun:stun1.l.google.com:19302'}];
   try{
     const {data,error}=await supabase.functions.invoke('turn-credentials');
     if(error)throw error;
     if(Array.isArray(data?.iceServers)&&data.iceServers.length)iceServers=[...iceServers,...data.iceServers];
   }catch(error){
     console.warn('TURN relay credentials are unavailable; using STUN only.',error?.message||error);
     setCallStatus('Trying a direct connection; relay server is not configured.');
   }
   const pc=new RTCPeerConnection({iceServers});
   pcRef.current=pc;stream.getTracks().forEach(track=>pc.addTrack(track,stream));
   pc.ontrack=event=>{if(event.streams?.[0])setRemoteStream(event.streams[0]);};
   pc.onicecandidate=event=>{if(event.candidate)sendCallSignal(targetId,{type:'ice',candidate:event.candidate}).catch(err=>setCallStatus(err.message));};
   pc.onconnectionstatechange=()=>{if(pc.connectionState==='connected')setCallStatus('Connected');if(['failed','disconnected'].includes(pc.connectionState))setCallStatus('Connection interrupted');};
   return pc;
 }
 async function startCall(mode){
   if(!selected||!me)return;
   try{callPeerRef.current=selected.id;callModeRef.current=mode;setCallMode(mode);setCallStatus('Calling…');const stream=await getMedia(mode);setLocalStream(stream);const pc=await makePeer(stream,selected.id);const offer=await pc.createOffer();await pc.setLocalDescription(offer);await sendCallSignal(selected.id,{type:'offer',offer:pc.localDescription,mode,from:me,fromName:callerName||'Wisal member'});}
   catch(error){setCallStatus(error.message||'Could not start call.');closeCall();}
 }
 async function acceptCall(){
   if(!incomingCall)return;
   try{const call=incomingCall;callPeerRef.current=call.from;incomingCallRef.current=null;callModeRef.current=call.mode;setCallMode(call.mode);setCallStatus('Connecting…');const stream=await getMedia(call.mode);setLocalStream(stream);const pc=await makePeer(stream,call.from);await pc.setRemoteDescription(new RTCSessionDescription(call.offer));for(const candidate of pendingIceRef.current.splice(0))await pc.addIceCandidate(new RTCIceCandidate(candidate));const answer=await pc.createAnswer();await pc.setLocalDescription(answer);await sendCallSignal(call.from,{type:'answer',answer:pc.localDescription});setIncomingCall(null);onCallAccepted?.(call);}
   catch(error){setCallStatus(error.message||'Could not accept call.');closeCall();}
 }
 async function toggleMute(){if(!localStream)return;const next=!muted;localStream.getAudioTracks().forEach(track=>track.enabled=!next);setMuted(next);}
 async function toggleCamera(){if(!localStream)return;const next=!cameraOn;localStream.getVideoTracks().forEach(track=>track.enabled=next);setCameraOn(next);}
 // Keep one user-scoped signaling subscription alive while the Messages screen is hidden.
 useEffect(()=>{
   if(!me)return;
   const channel=supabase.channel('wisal-inbox:'+me,{config:{private:true}});
   channel.on('broadcast',{event:'signal'},async({payload})=>{try{
     if(payload.type==='offer'&&!callModeRef.current&&!incomingCallRef.current){callPeerRef.current=payload.from;incomingCallRef.current=payload;setIncomingCall(payload);setCallStatus('Incoming '+payload.mode+' call');}
     else if(payload.type==='answer'&&pcRef.current){await pcRef.current.setRemoteDescription(new RTCSessionDescription(payload.answer));for(const candidate of pendingIceRef.current.splice(0))await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));}
     else if(payload.type==='ice'){if(pcRef.current?.remoteDescription)await pcRef.current.addIceCandidate(new RTCIceCandidate(payload.candidate));else pendingIceRef.current.push(payload.candidate);}
     else if(payload.type==='hangup')closeCall();
   }catch(error){setCallStatus(error.message||'Call signaling error.');}}).subscribe();
   return()=>{supabase.removeChannel(channel);closeCall();};
 },[me]);
 useEffect(()=>{if(localVideoRef.current&&localStream)localVideoRef.current.srcObject=localStream;},[localStream,callMode]);
 useEffect(()=>{if(remoteVideoRef.current&&remoteStream)remoteVideoRef.current.srcObject=remoteStream;},[remoteStream,callMode]);
 async function endCall(){try{if(callPeerRef.current)await sendCallSignal(callPeerRef.current,{type:'hangup'});}catch{}closeCall();}
 useEffect(()=>{onIncomingCallChange?.(incomingCall?{call:incomingCall,accept:acceptCall,decline:endCall}:null);},[incomingCall]);
 useEffect(()=>{onCallUiChange?.(callMode?{callMode,callStatus,localStream,remoteStream,muted,cameraOn,toggleMute,toggleCamera,endCall}:null);},[callMode,callStatus,localStream,remoteStream,muted,cameraOn]);

 const visible=conversations.filter(c=>(c.contact?.display_name||c.contact?.username||'').toLowerCase().includes(filter.toLowerCase()));
 const callPeople=people.filter(p=>(p.display_name||p.username||'').toLowerCase().includes(filter.toLowerCase())&&p.id!==me).slice(0,40);
 const formatTime=value=>value?new Date(value).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}):'';
 return <section className={selected?'wa-layout has-chat':'wa-layout'}>
  <aside className="wa-sidebar"><div className="wa-sidebar-head"><div><span className="wa-kicker">WISAL MESSAGES</span><h2>Chats</h2></div><button className="wa-new-chat" onClick={()=>setShowPeople(v=>!v)} aria-label="New chat">＋</button></div>
   <div className="wa-list-tabs" role="tablist" aria-label="Message views"><button type="button" role="tab" aria-selected={listTab==='chats'} className={listTab==='chats'?'active':''} onClick={()=>setListTab('chats')}>Chats <span>{conversations.length}</span></button><button type="button" role="tab" aria-selected={listTab==='calls'} className={listTab==='calls'?'active':''} onClick={()=>setListTab('calls')}>Calls</button></div>
   <div className="wa-search"><Icon name="search"/><input value={filter} onChange={e=>setFilter(e.target.value)} placeholder={listTab==='calls'?'Find someone to call':'Search or start a new chat'}/></div>
   {showPeople&&<div className="wa-people"><b>Start a conversation</b>{people.filter(p=>(p.display_name||p.username||'').toLowerCase().includes(filter.toLowerCase())).slice(0,12).map(p=><button key={p.id} onClick={()=>{onSelect(p);setShowPeople(false);setFilter('')}}><Avatar name={p.display_name||p.username} url={p.avatar_url}/><span>{p.display_name||p.username||'Wisal member'}<small>@{p.username||'member'}</small></span></button>)}</div>}
   <div className="wa-chat-list">{listTab==='chats'?<>{visible.map(c=><button key={c.id} className={selected?.conversation_id===c.id?'wa-chat-row active':'wa-chat-row'} onClick={()=>onSelect(c.contact)}><Avatar name={c.contact?.display_name||c.contact?.username} url={c.contact?.avatar_url} size="lg"/><span className="wa-chat-info"><b>{c.contact?.display_name||c.contact?.username||'Conversation'}</b><small>{c.lastMessage||'Start a conversation'}</small></span><time>{formatTime(c.lastMessageAt)}</time></button>)}{!visible.length&&!showPeople&&<div className="wa-list-empty">No chats found. Start a new conversation.</div>}</>:<>{callPeople.map(p=><button key={p.id} className={selected?.id===p.id?'wa-chat-row active':'wa-chat-row'} onClick={()=>onSelect(p)}><Avatar name={p.display_name||p.username} url={p.avatar_url} size="lg"/><span className="wa-chat-info"><b>{p.display_name||p.username||'Wisal member'}</b><small>Available for a voice or video call</small></span><span className="wa-call-person-icon" aria-hidden="true"><Icon name="phone"/></span></button>)}{!callPeople.length&&<div className="wa-list-empty">No people found. Try another name.</div>}</>}</div>
  </aside>
  <div className="wa-chat-pane">{selected?<><header className="wa-chat-head"><button className="wa-back" onClick={()=>onSelect(null)}>‹</button><Avatar name={selected.name} url={selected.avatar_url}/><div><b>{selected.name}</b><small>Wisal conversation</small></div><div className="wa-call-actions"><button type="button" aria-label="Voice call" title="Voice call" onClick={()=>startCall('audio')}><Icon name="phone"/></button><button type="button" aria-label="Video call" title="Video call" onClick={()=>startCall('video')}><Icon name="video"/></button></div></header>{(callMode||incomingCall)&&<div className="wisal-call-panel">{incomingCall&&!callMode?<><div className="wisal-call-avatar"><Avatar name={incomingCall.fromName||selected.name} url={selected.avatar_url} size="xl"/></div><b>Incoming {incomingCall.mode==='video'?'video':'voice'} call</b><span>{incomingCall.fromName||selected.name}</span><div className="wisal-call-controls"><button className="accept" onClick={acceptCall}>Accept</button><button className="decline" onClick={endCall}>Decline</button></div></>:<><div className="wisal-call-videos">{callMode==='video'&&<video ref={remoteVideoRef} autoPlay playsInline className="wisal-remote-video"/>}{callMode==='video'&&<video ref={localVideoRef} autoPlay muted playsInline className="wisal-local-video"/>}{callMode==='audio'&&<div className="wisal-audio-avatar"><Avatar name={selected.name} url={selected.avatar_url} size="xl"/></div>}</div><b>{callMode==='video'?'Video call':'Voice call'}</b><span>{callStatus||'Connecting…'}</span><div className="wisal-call-controls">{callMode==='video'&&<button onClick={toggleCamera}>{cameraOn?'Camera off':'Camera on'}</button>}<button onClick={toggleMute}>{muted?'Unmute':'Mute'}</button><button className="decline" onClick={endCall}>End call</button></div></>}</div>}<div className="wa-message-area">{items.length===0&&<div className="wa-first-message">This is the beginning of your conversation. Say hello 👋</div>}{items.map(m=><div key={m.id} className={m.sender_id===me?'wa-message mine':'wa-message'}><p>{m.content}</p><time>{formatTime(m.created_at)}</time></div>)}</div><form className="wa-compose" onSubmit={onSend}><input value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Type a message" aria-label="Type a message"/><button disabled={!draft.trim()} aria-label="Send message"><Icon name="send"/></button></form></>:<div className="wa-welcome"><div className="wa-welcome-mark">W</div><h2>Keep your conversations close</h2><p>Choose a chat to continue, or start a new conversation with someone in Wisal.</p><button onClick={()=>setShowPeople(true)}>＋ New chat</button></div>}</div>
 </section>;
}
function ProfileView({draft,setDraft,onSave,busy,email,profile,posts,followStats,onOpenFollowList,onUploadAvatar,avatarUploading}) {
 const [editing,setEditing]=useState(false);
 const [settingsOpen,setSettingsOpen]=useState(false);
 const [securityBusy,setSecurityBusy]=useState(false);
 const [settingsMessage,setSettingsMessage]=useState('');
 const ownPosts=posts.filter(post=>post.user_id===profile?.id);
 const name=profile?.display_name||profile?.username||email?.split('@')[0]||'Wisal member';
 async function sendPasswordReset(){
  if(!email)return;
  setSecurityBusy(true);setSettingsMessage('');
  try {
   const {error}=await supabase.auth.resetPasswordForEmail(normalizeEmail(email),{redirectTo:authRedirectUrl()});
   if(error)throw error;
   setSettingsMessage('A password reset link has been sent to your email. Check your inbox and spam folder.');
  } catch(error) {
   setSettingsMessage('Unable to send the reset link: '+authErrorMessage(error));
  } finally {setSecurityBusy(false);}
 }
 return <section className="profile-page profile-page-pro">
  <div className="profile-cover">
   <div className="profile-cover-orbit profile-cover-orbit-one"></div><div className="profile-cover-orbit profile-cover-orbit-two"></div>
   <span className="profile-cover-label">WISAL COMMUNITY</span>
  </div>
  <div className="profile-header-card profile-header-pro">
   <div className="profile-hero profile-hero-pro"><Avatar name={name} url={profile?.avatar_url} size="xl"/><div className="profile-identity"><h2>{name}</h2><span>@{profile?.username||'wisal_member'}</span><div className="profile-actions"><button className="btn btn-outline" type="button" onClick={()=>setEditing(v=>!v)}>{editing?'Cancel':'Edit profile'}</button><button className="profile-share-btn" type="button" onClick={()=>{if(navigator.clipboard)navigator.clipboard.writeText(window.location.href).catch(()=>{});}}>Share profile</button><button className="profile-share-btn" type="button" onClick={()=>setSettingsOpen(v=>!v)}>{settingsOpen?'Close settings':'Account settings'}</button></div></div></div>
   <div className="profile-stats"><div><b>{ownPosts.length}</b><span>Posts</span></div><button type="button" onClick={()=>onOpenFollowList('followers')}><b>{followStats.followers}</b><span>Followers</span></button><button type="button" onClick={()=>onOpenFollowList('following')}><b>{followStats.following}</b><span>Following</span></button></div>
   <div className="profile-bio">{profile?.bio||'Add a bio to tell people a little about yourself.'}</div>
  </div>
  {editing&&<form className="profile-edit-card profile-form" onSubmit={e=>{onSave(e);setEditing(false)}}><h3>Edit profile</h3><div className="profile-avatar-controls"><Avatar name={name} url={profile?.avatar_url} size="lg"/><div><b>Profile photo</b><small>JPG, PNG or WebP · up to 5 MB</small><label className="btn btn-outline profile-avatar-change" htmlFor="wisal-avatar-upload">{avatarUploading?'Uploading…':'Change photo'}</label><input id="wisal-avatar-upload" className="profile-avatar-input" type="file" accept="image/jpeg,image/png,image/webp" disabled={avatarUploading} onChange={e=>{const file=e.target.files?.[0];if(file)onUploadAvatar(file);e.target.value=''}}/></div></div><label>Display name<input value={draft.display_name} onChange={e=>setDraft(v=>({...v,display_name:e.target.value}))}/></label><label>Username<input value={draft.username} onChange={e=>setDraft(v=>({...v,username:e.target.value}))}/></label><label>Bio<textarea value={draft.bio} onChange={e=>setDraft(v=>({...v,bio:e.target.value}))}/></label><p>{email}</p><button className="btn btn-primary" disabled={busy}>{busy?'Saving…':'Save changes'}</button></form>}
  {settingsOpen&&<section className="profile-settings-card"><div className="profile-settings-heading"><div><span className="eyebrow">ACCOUNT & SECURITY</span><h3>Account settings</h3></div><span className="profile-settings-shield">✦</span></div><div className="profile-setting-row"><div><b>Email address</b><small>{email||'No email available'}</small></div><span className="profile-setting-status">Account email</span></div><div className="profile-setting-row"><div><b>Password & security</b><small>Send a secure password reset link to your email.</small></div><button type="button" className="btn btn-outline" onClick={sendPasswordReset} disabled={securityBusy||!email}>{securityBusy?'Sending…':'Reset password'}</button></div>{settingsMessage&&<p className="profile-settings-message" role="status">{settingsMessage}</p>}<p className="profile-settings-note">Your profile details are visible according to the community settings currently supported by Wisal.</p></section>}
  <div className="profile-posts-heading"><span><Icon name="grid"/> POSTS</span><small>{ownPosts.length} shared</small></div>
  {ownPosts.length?<div className="profile-post-grid">{ownPosts.map(post=><article className="profile-post-tile" key={post.id}>{post.media_url?(post.media_type==='video'?<video src={post.media_url} muted playsInline/>:<img src={post.media_url} alt="Your post"/>):<div className="profile-text-tile"><p>{post.content}</p></div>}<div className="profile-tile-overlay"><span>♥ {post.likes?.length||0}</span><span>▢ {post.comments?.length||0}</span></div></article>)}</div>:<div className="profile-empty"><span className="profile-empty-icon"><Icon name="grid"/></span><h3>Share your first post</h3><p>When you share photos and updates, they will appear on your profile.</p></div>}
 </section>;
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
    close:<><path d="m18 6-12 12M6 6l12 12"/></>,
    phone:<><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.4 19.4 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.4 2.7a2 2 0 0 1-.6 1.7L7 9.9a16 16 0 0 0 6 6l1.8-1.9a2 2 0 0 1 1.7-.6l2.7.4a2 2 0 0 1 1.8 2.1Z"/></>,
    video:<><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/></>
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]||paths.home}</svg>;
}

export default function App() {
  const [session,setSession] = useState(null);
  const [incomingCallPrompt,setIncomingCallPrompt] = useState(null);
  const [activeCallUi,setActiveCallUi] = useState(null);
  const globalLocalVideoRef=useRef(null);
  const globalRemoteVideoRef=useRef(null);
  useEffect(()=>{if(globalLocalVideoRef.current&&activeCallUi?.localStream)globalLocalVideoRef.current.srcObject=activeCallUi.localStream;},[activeCallUi?.localStream,activeCallUi?.callMode]);
  useEffect(()=>{if(globalRemoteVideoRef.current&&activeCallUi?.remoteStream)globalRemoteVideoRef.current.srcObject=activeCallUi.remoteStream;},[activeCallUi?.remoteStream,activeCallUi?.callMode]);
  const [profile,setProfile] = useState(null); const [viewedProfile,setViewedProfile] = useState(null); const viewedProfileRequestRef=useRef(0); const [viewedProfilePosts,setViewedProfilePosts] = useState([]); const [viewedProfileReels,setViewedProfileReels] = useState([]); const [viewedProfileTab,setViewedProfileTab] = useState('posts'); const [viewedProfileStats,setViewedProfileStats] = useState({followers:0,following:0}); const [viewedProfileFollowed,setViewedProfileFollowed] = useState(false);
  const [posts,setPosts] = useState([]);
  const [loading,setLoading] = useState(true);
  const [authOpen,setAuthOpen] = useState(false);
  const [authMode,setAuthMode] = useState('login');
  const [email,setEmail] = useState('');
  const [password,setPassword] = useState('');
  const [confirmPassword,setConfirmPassword] = useState('');
  const [username,setUsername] = useState('');
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const [composer,setComposer] = useState('');
  const [postMediaFile,setPostMediaFile] = useState(null);
  const [mediaEditorOpen,setMediaEditorOpen] = useState(false);
  const mediaDialogRef=useRef(null);
  useEffect(()=>{
    if(!mediaEditorOpen)return;
    const previousFocus=document.activeElement;
    const dialog=mediaDialogRef.current;
    const getFocusable=()=>Array.from(dialog?.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])')||[]).filter(el=>el.getClientRects().length>0);
    const first=getFocusable()[0];
    (first||dialog)?.focus();
    const handleKeyDown=(event)=>{
      if(event.key==='Escape'){event.preventDefault();setMediaEditorOpen(false);return;}
      if(event.key!=='Tab')return;
      const items=getFocusable();
      if(!items.length){event.preventDefault();dialog?.focus();return;}
      const firstItem=items[0],lastItem=items[items.length-1];
      if(event.shiftKey&&(document.activeElement===firstItem||!dialog?.contains(document.activeElement))){event.preventDefault();lastItem.focus();}
      else if(!event.shiftKey&&(document.activeElement===lastItem||!dialog?.contains(document.activeElement))){event.preventDefault();firstItem.focus();}
    };
    document.addEventListener('keydown',handleKeyDown);
    return ()=>{
      document.removeEventListener('keydown',handleKeyDown);
      if(previousFocus?.isConnected)previousFocus.focus();
    };
  },[mediaEditorOpen]);
  const [mediaReady,setMediaReady] = useState(false);
  const [mediaFilter,setMediaFilter] = useState('none');
  const [mediaRotation,setMediaRotation] = useState(0);
  const [mediaRatio,setMediaRatio] = useState('original');
  const [videoTrimStart,setVideoTrimStart] = useState(0);
  const [videoTrimEnd,setVideoTrimEnd] = useState(0);
  const [videoDuration,setVideoDuration] = useState(0);
  const mediaPreviewUrl=useMemo(()=>postMediaFile?URL.createObjectURL(postMediaFile):null,[postMediaFile]);
  useEffect(()=>()=>{if(mediaPreviewUrl)URL.revokeObjectURL(mediaPreviewUrl)},[mediaPreviewUrl]);



  // Keep keyboard focus inside the media studio while it is open.
  useEffect(()=>{
    if(!mediaEditorOpen)return;
    const dialog=document.querySelector('.media-editor-backdrop .media-editor');
    if(!dialog)return;
    const previousFocus=document.activeElement;
    const focusable=()=>Array.from(dialog.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])'));
    const first=focusable()[0];
    first?.focus();
    const handleKeyDown=(event)=>{
      if(event.key==='Escape'){
        event.preventDefault();
        setMediaEditorOpen(false);
        return;
      }
      if(event.key!=='Tab')return;
      const items=focusable();
      if(!items.length){event.preventDefault();dialog.focus();return;}
      const firstItem=items[0];
      const lastItem=items[items.length-1];
      if(event.shiftKey&&document.activeElement===firstItem){event.preventDefault();lastItem.focus();}
      else if(!event.shiftKey&&document.activeElement===lastItem){event.preventDefault();firstItem.focus();}
    };
    document.addEventListener('keydown',handleKeyDown);
    return ()=>{
      document.removeEventListener('keydown',handleKeyDown);
      if(previousFocus&&typeof previousFocus.focus==='function'&&previousFocus.isConnected)previousFocus.focus();
    };
  },[mediaEditorOpen]);
  const mediaFilters = {none:'none',vivid:'saturate(1.45) contrast(1.08)',warm:'sepia(.22) saturate(1.2)',mono:'grayscale(1)',fade:'contrast(.88) brightness(1.08) saturate(.75)'};

  const [postMenuId,setPostMenuId] = useState(null);
  const [posting,setPosting] = useState(false);
  const [activeNav,setActiveNav] = useState('home');
  const [createReelRequest,setCreateReelRequest] = useState(0);
  const [liked,setLiked] = useState({});
  const [commentText,setCommentText] = useState({});
  const [openComments,setOpenComments] = useState(null);
  const [people,setPeople]=useState([]);
  const [searchTerm,setSearchTerm]=useState('');
  const [peopleLoading,setPeopleLoading]=useState(false);
  const [recommendations,setRecommendations]=useState(null);
  const [recommendationsLoading,setRecommendationsLoading]=useState(false);
  const peopleSearchRequestRef=useRef(0);
  const [notifications,setNotifications]=useState([]);
  const [unreadNotificationCount,setUnreadNotificationCount]=useState(0);
  const [conversations,setConversations]=useState([]);
  const [selectedChat,setSelectedChat]=useState(null);
  const [chatMessages,setChatMessages]=useState([]);
  const [chatDraft,setChatDraft]=useState('');
  const openingChatsRef=useRef(new Set());
  const openChatRequestRef=useRef(0);
  const [profileDraft,setProfileDraft]=useState({username:'',display_name:'',bio:''});
  const [savingProfile,setSavingProfile]=useState(false);
  const [avatarUploading,setAvatarUploading]=useState(false);
  const [followStats,setFollowStats]=useState({followers:0,following:0});
  const [followListMode,setFollowListMode]=useState(null);
  const [followList,setFollowList]=useState([]);
  const [followListLoading,setFollowListLoading]=useState(false);
  const [savedPostIds,setSavedPostIds]=useState([]);
  const [savedPosts,setSavedPosts]=useState([]);
  const [stories,setStories]=useState([]);
  const [storyFile,setStoryFile]=useState(null);
  const [storyPreviewUrl,setStoryPreviewUrl]=useState('');
  const [storyCaption,setStoryCaption]=useState('');
  const [selectedStory,setSelectedStory]=useState(null);
  const [storyBusy,setStoryBusy]=useState(false);

  // Keep keyboard focus inside the active media/story dialog and restore it on close.
  useEffect(()=>{
    const dialog=mediaEditorOpen
      ? document.querySelector('.media-editor[role="dialog"]')
      : storyFile ? document.querySelector('.story-creator[role="dialog"]') : null;
    if(!dialog)return;
    const previousFocus=document.activeElement;
    const focusable=()=>Array.from(dialog.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter(el=>el.getAttribute('aria-hidden')!=='true'&&el.offsetParent!==null);
    const items=focusable();
    if(items[0])items[0].focus();else{dialog.setAttribute('tabindex','-1');dialog.focus();}
    const handleKeyDown=(event)=>{
      if(event.key==='Escape'){
        event.preventDefault();
        if(mediaEditorOpen)setMediaEditorOpen(false);
        else{setStoryFile(null);setStoryCaption('');}
        return;
      }
      if(event.key!=='Tab')return;
      const current=focusable();
      if(!current.length){event.preventDefault();dialog.focus();return;}
      const first=current[0],last=current[current.length-1];
      if(event.shiftKey&&(document.activeElement===first||!dialog.contains(document.activeElement))){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&(document.activeElement===last||!dialog.contains(document.activeElement))){event.preventDefault();first.focus();}
    };
    document.addEventListener('keydown',handleKeyDown);
    return()=>{
      document.removeEventListener('keydown',handleKeyDown);
      if(previousFocus&&typeof previousFocus.focus==='function')previousFocus.focus();
    };
  },[mediaEditorOpen,storyFile]);

  useEffect(() => {
    let alive=true;
    const {data:{subscription}} = supabase.auth.onAuthStateChange((event,next)=>{
      if(!alive)return;
      setSession(next);
      if(event==='PASSWORD_RECOVERY'){
        setAuthMode('recovery');setAuthOpen(true);setPassword('');setConfirmPassword('');
        setMessage('Enter and confirm your new password to complete the reset.');
      }
    });
    supabase.auth.getSession().then(({data,error})=>{
      if(!alive)return;
      if(error)setMessage(authErrorMessage(error));
      setSession(data.session);
    }).catch(error=>{if(alive)setMessage(authErrorMessage(error));});
    return ()=>{alive=false;subscription.unsubscribe();};
  }, []);
  useEffect(() => {
    if (!session?.user) { setProfile(null); return; }
    let alive=true;
    supabase.from('profiles').select('*').eq('id',session.user.id).maybeSingle()
      .then(({data})=>{if(alive)setProfile(data)});
    return ()=>{alive=false};
  },[session]);

  useEffect(() => { loadPosts(); },[session]);
  useEffect(()=>{if(session?.user?.id)loadRecommendations();else setRecommendations(null)},[session?.user?.id]);
  useEffect(()=>{if(profile)setProfileDraft({username:profile.username||'',display_name:profile.display_name||'',bio:profile.bio||''})},[profile]);
  useEffect(()=>{if(activeNav==='home')loadPeople();if(!session?.user)return;if(activeNav==='heart')loadNotifications();if(activeNav==='send'){loadConversations();loadPeople()}},[activeNav,session]);
  useEffect(()=>{if(session?.user?.id){loadFollowStats();loadSavedPosts();loadNotifications();}else{setFollowStats({followers:0,following:0});setSavedPostIds([]);setSavedPosts([]);setNotifications([]);setUnreadNotificationCount(0)}},[session?.user?.id]);
  useEffect(()=>{if(activeNav==='saved'&&session?.user?.id)loadSavedPosts();},[activeNav,session?.user?.id]);
  useEffect(()=>{if(!session?.user?.id)return;const channel=supabase.channel('notifications-'+session.user.id).on('postgres_changes',{event:'INSERT',schema:'public',table:'notifications',filter:'user_id=eq.'+session.user.id},()=>{loadNotifications()}).subscribe();return()=>{supabase.removeChannel(channel)}},[session?.user?.id]);
  useEffect(()=>{loadStories();},[]);
  useEffect(()=>{if(!storyFile){setStoryPreviewUrl('');return;}const url=URL.createObjectURL(storyFile);setStoryPreviewUrl(url);return()=>URL.revokeObjectURL(url)},[storyFile]);
  useEffect(()=>{
    if(!selectedStory||selectedStory.media_type==='video')return;
    const group=stories.filter(s=>s.user_id===selectedStory.user_id);
    const index=group.findIndex(s=>s.id===selectedStory.id);
    const timer=window.setTimeout(()=>setSelectedStory(index>=0&&index<group.length-1?group[index+1]:null),6000);
    return()=>window.clearTimeout(timer);
  },[selectedStory,stories]);
  useEffect(()=>{if(activeNav!=='search')return;const timer=setTimeout(()=>loadPeople(searchTerm),300);return()=>clearTimeout(timer)},[searchTerm,activeNav,session?.user?.id]);
  useEffect(()=>{if(!selectedChat?.conversation_id)return;const channel=supabase.channel('chat-'+selectedChat.conversation_id).on('postgres_changes',{event:'INSERT',schema:'public',table:'messages',filter:'conversation_id=eq.'+selectedChat.conversation_id},payload=>{setChatMessages(current=>current.some(m=>m.id===payload.new.id)?current:[...current,payload.new])}).subscribe();return()=>{supabase.removeChannel(channel)}},[selectedChat?.conversation_id]);
  async function loadFollowStats(){if(!session?.user?.id)return;const uid=session.user.id;const [followers,following]=await Promise.all([supabase.from('follows').select('*',{count:'exact',head:true}).eq('following_id',uid),supabase.from('follows').select('*',{count:'exact',head:true}).eq('follower_id',uid)]);if(followers.error||following.error){setMessage('Could not load follow counts.');return}setFollowStats({followers:followers.count||0,following:following.count||0})}
  async function openFollowList(mode,targetUserId=session?.user?.id){if(!targetUserId)return;setFollowListMode(mode);setFollowListLoading(true);setFollowList([]);const column=mode==='followers'?'follower_id':'following_id';const filter=mode==='followers'?'following_id':'follower_id';const {data,error}=await supabase.from('follows').select(column).eq(filter,targetUserId).order('created_at',{ascending:false});if(error){setMessage('Could not load '+mode+': '+error.message);setFollowListLoading(false);return}const ids=(data||[]).map(row=>row[column]);if(!ids.length){setFollowListLoading(false);return}const {data:profiles,error:profileError}=await supabase.from('profiles').select('id,username,display_name,avatar_url').in('id',ids);if(profileError){setMessage('Could not load profiles: '+profileError.message);setFollowListLoading(false);return}const ordered=ids.map(id=>(profiles||[]).find(p=>p.id===id)).filter(Boolean);setFollowList(ordered.map(p=>({...p,followed:people.some(x=>x.id===p.id&&x.followed)})));setFollowListLoading(false)}
  async function loadPeople(term=''){const requestId=++peopleSearchRequestRef.current;const uid=session?.user?.id;setPeopleLoading(true);try{let q=supabase.from('profiles').select('id,username,display_name,avatar_url').order('created_at',{ascending:false}).limit(50);if(uid)q=q.neq('id',uid);const value=term.trim();if(value)q=q.or('username.ilike.%'+value+'%,display_name.ilike.%'+value+'%');const {data,error}=await q;if(requestId!==peopleSearchRequestRef.current)return;if(error)throw error;const {data:f,error:followError}=uid?await supabase.from('follows').select('following_id').eq('follower_id',uid):{data:[],error:null};if(requestId!==peopleSearchRequestRef.current)return;if(followError)throw followError;const ids=new Set((f||[]).map(x=>x.following_id));setPeople((data||[]).map(p=>({...p,followed:ids.has(p.id)})));}catch(error){if(requestId===peopleSearchRequestRef.current)setMessage('Search failed: '+(error.message||'Please try again.'));}finally{if(requestId===peopleSearchRequestRef.current)setPeopleLoading(false);}}
  async function loadRecommendations(){if(!session?.user?.id)return;setRecommendationsLoading(true);try{const {data,error}=await supabase.functions.invoke('wisal-recommendations',{body:{}});if(error)throw error;if(data?.error)throw new Error(data.error);setRecommendations(data);}catch(error){setMessage('Could not load recommendations: '+(error.message||'Please try again.'));}finally{setRecommendationsLoading(false);}}
  async function joinCommunity(community){if(!session?.user){setAuthMode('login');setAuthOpen(true);return}const {error}=await supabase.from('community_members').insert({community_id:community.id,user_id:session.user.id});if(error){setMessage(error.code==='23505'?'You already joined this community.':'Could not join community: '+error.message);return}setMessage('You joined '+community.name+'.');await loadRecommendations();}
  function openRecommendedPost(postId){setActiveNav('home');window.setTimeout(()=>{const target=document.getElementById('post-'+postId);if(target)target.scrollIntoView({behavior:'smooth',block:'start'});},120);}
  async function loadSavedPosts(){if(!session?.user?.id)return;const {data:rows,error}=await supabase.from('saved_posts').select('post_id').eq('user_id',session.user.id).order('created_at',{ascending:false});if(error){setMessage('Could not load saved posts: '+error.message);return}const ids=(rows||[]).map(x=>x.post_id);setSavedPostIds(ids);if(!ids.length){setSavedPosts([]);return}const {data,error:postsError}=await supabase.from('posts').select('id,user_id,content,media_url,media_type,created_at,profiles!posts_user_id_fkey(username,display_name,avatar_url),likes(user_id),comments(id,content,created_at,profiles!comments_user_id_fkey(username))').in('id',ids);if(postsError){setMessage(postsError.message);return}setSavedPosts((data||[]).sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id)))}
  async function toggleSavePost(post){if(!session?.user){setAuthMode('login');setAuthOpen(true);return}const saved=savedPostIds.includes(post.id);const result=saved?await supabase.from('saved_posts').delete().eq('user_id',session.user.id).eq('post_id',post.id):await supabase.from('saved_posts').insert({user_id:session.user.id,post_id:post.id});if(result.error){setMessage('Could not '+(saved?'unsave: ':'save post: ')+result.error.message);return}setSavedPostIds(ids=>saved?ids.filter(id=>id!==post.id):[post.id,...ids]);if(activeNav==='saved')await loadSavedPosts();setMessage(saved?'Post removed from saved.':'Post saved.')}
  async function loadStories(){try{const {data,error}=await supabase.from('stories').select('id,user_id,media_url,media_type,caption,created_at,expires_at,profiles!stories_user_id_fkey(username,display_name,avatar_url)').gt('expires_at',new Date().toISOString()).order('created_at',{ascending:false}).limit(100);if(error)throw error;const signedStories=await Promise.all((data||[]).map(async story=>{const remainingSeconds=Math.floor((new Date(story.expires_at).getTime()-Date.now())/1000);if(!Number.isFinite(remainingSeconds)||remainingSeconds<=0)return null;const expiresIn=Math.min(24*60*60,remainingSeconds);const publicMarker='/storage/v1/object/public/stories/';const markerIndex=story.media_url.indexOf(publicMarker);const objectPath=markerIndex>=0?decodeURIComponent(story.media_url.slice(markerIndex+publicMarker.length).split('?')[0]):story.media_url;if(story.media_url.startsWith('http')&&markerIndex<0)return null;const {data:signed,error:signedError}=await supabase.storage.from('stories').createSignedUrl(objectPath,expiresIn);if(signedError){console.warn('Could not sign story media:',story.id,signedError.message);return null}return {...story,media_url:signed.signedUrl}}));setStories(signedStories.filter(Boolean))}catch(error){setMessage('Could not load stories: '+(error.message||'Unknown error'))}}
  async function publishStory(e){e.preventDefault();if(!session?.user){setAuthMode('login');setAuthOpen(true);return}if(!storyFile){setMessage('Choose a photo or video for your story.');return}if(!['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime'].includes(storyFile.type)){setMessage('Unsupported file format.');return}if(storyFile.size>50*1024*1024){setMessage('Story exceeds the 50 MB limit.');return}setStoryBusy(true);const path=session.user.id+'/'+Date.now()+'-'+storyFile.name.replace(/[^a-zA-Z0-9._-]/g,'_');try{const {error:upErr}=await supabase.storage.from('stories').upload(path,storyFile,{contentType:storyFile.type});if(upErr)throw upErr;const media_type=storyFile.type.startsWith('video/')?'video':'image';const {error:dbErr}=await supabase.from('stories').insert({user_id:session.user.id,media_url:path,media_type,caption:storyCaption.trim()});if(dbErr){await supabase.storage.from('stories').remove([path]);throw dbErr}setStoryFile(null);setStoryCaption('');const input=document.getElementById('wisal-story-file');if(input)input.value='';await loadStories();setMessage('Your story is live for 24 hours.')}catch(err){setMessage('Could not publish story: '+(err.message||'Unknown error'))}finally{setStoryBusy(false)}}
  async function sharePost(post){const url=window.location.origin+window.location.pathname+'#post-'+post.id;try{if(navigator.share)await navigator.share({title:'Post from Wisal',text:post.content||'View this post on Wisal',url});else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url);setMessage('Post link copied.')}else setMessage('Sharing is not supported in this browser.')}catch(err){if(err.name!=='AbortError')setMessage('Could not share post.')}}
  async function loadNotifications(){const {data,error}=await supabase.from('notifications').select('id,type,created_at,read_at,actor:profiles!notifications_actor_id_fkey(username,display_name)').order('created_at',{ascending:false}).limit(50);if(error)setMessage(error.message);else{setNotifications(data||[]);setUnreadNotificationCount((data||[]).filter(n=>!n.read_at).length)}}
  async function markNotificationsRead(){if(!session?.user?.id)return;const {error}=await supabase.from('notifications').update({read_at:new Date().toISOString()}).eq('user_id',session.user.id).is('read_at',null);if(error){setMessage('Could not mark notifications as read: '+error.message);return}await loadNotifications()}
  async function loadConversations(){
    const {data,error}=await supabase.from('conversations').select('id,user_one,user_two,created_at').or('user_one.eq.'+session.user.id+',user_two.eq.'+session.user.id);
    if(error){setMessage(error.message);return}
    const rows=data||[];
    if(!rows.length){setConversations([]);return}
    const ids=rows.map(x=>x.user_one===session.user.id?x.user_two:x.user_one);
    const [profilesResult,latestResults]=await Promise.all([
      supabase.from('profiles').select('id,username,display_name,avatar_url').in('id',ids),
      Promise.all(rows.map(async conversation=>{
        const result=await supabase.from('messages')
          .select('id,conversation_id,content,created_at,sender_id')
          .eq('conversation_id',conversation.id)
          .order('created_at',{ascending:false})
          .limit(1);
        return {conversationId:conversation.id,data:result.data?.[0]||null,error:result.error};
      }))
    ]);
    if(profilesResult.error){setMessage('Could not load conversation profiles: '+profilesResult.error.message);return}
    const failed=latestResults.find(item=>item.error);
    if(failed)setMessage('Some conversation previews could not be refreshed.');
    const latest=new Map(latestResults.map(item=>[item.conversationId,item.data]));
    const profiles=profilesResult.data||[];
    setConversations(rows.map(conversation=>{
      const last=latest.get(conversation.id);
      const contactId=conversation.user_one===session.user.id?conversation.user_two:conversation.user_one;
      return {...conversation,contact:profiles.find(profile=>profile.id===contactId),lastMessage:last?.content||'',lastMessageAt:last?.created_at||conversation.created_at};
    }).sort((a,b)=>new Date(b.lastMessageAt)-new Date(a.lastMessageAt)));
  }
  async function openChat(p){
    if(!p){openChatRequestRef.current++;setSelectedChat(null);setChatMessages([]);return;}
    if(!session?.user){setAuthMode('login');setAuthOpen(true);return;}
    if(!p.id||p.id===session.user.id){setMessage('You cannot message your own account.');return;}
    if(openingChatsRef.current.has(p.id))return;
    openingChatsRef.current.add(p.id);
    const requestId=++openChatRequestRef.current;
    setActiveNav('send');setMessage('');
    const uid=session.user.id;
    const pairFilter='and(user_one.eq.'+uid+',user_two.eq.'+p.id+'),and(user_one.eq.'+p.id+',user_two.eq.'+uid+')';
    try {
      const findConversation=()=>supabase.from('conversations')
        .select('id,user_one,user_two,created_at')
        .or(pairFilter).order('created_at',{ascending:false}).limit(1);
      const {data:matches,error:lookupError}=await findConversation();
      if(lookupError)throw lookupError;
      let conv=matches?.[0];
      if(!conv){
        const {data,error}=await supabase.from('conversations')
          .insert({user_one:uid,user_two:p.id})
          .select('id,user_one,user_two,created_at').single();
        if(error){
          // A concurrent opener may have created the pair first. Re-read before failing.
          const {data:recovered,error:recoveryError}=await findConversation();
          if(recoveryError||!recovered?.length)throw error;
          conv=recovered[0];
        } else conv=data;
      }
      if(requestId!==openChatRequestRef.current)return;
      setSelectedChat({...p,conversation_id:conv.id,name:p.display_name||p.username||'Wisal member'});
      const {data,error}=await supabase.from('messages').select('id,sender_id,content,created_at')
        .eq('conversation_id',conv.id).order('created_at',{ascending:true});
      if(error)throw error;
      if(requestId!==openChatRequestRef.current)return;
      setChatMessages(data||[]);
      await loadConversations();
    } catch(error) {
      setMessage('Could not open chat: '+(error.message||'Please try again.'));
    } finally {
      openingChatsRef.current.delete(p.id);
    }
  }
  async function sendChat(e){e.preventDefault();const content=chatDraft.trim();if(!content||!selectedChat||!session?.user)return;const {data,error}=await supabase.from('messages').insert({conversation_id:selectedChat.conversation_id,sender_id:session.user.id,content}).select('id,sender_id,content,created_at').single();if(error)setMessage(error.message);else{setChatDraft('');setChatMessages(current=>current.some(m=>m.id===data.id)?current:[...current,data]);await loadConversations()}}
  async function openProfile(id){if(!id)return;const requestId=++viewedProfileRequestRef.current;if(id===session?.user?.id){setActiveNav('user');return}setActiveNav('public-profile');setViewedProfile(null);setViewedProfilePosts([]);setViewedProfileReels([]);setViewedProfileTab('posts');const [profileResult,postsResult,reelsResult,followersResult,followingResult,relationResult]=await Promise.all([supabase.from('profiles').select('*').eq('id',id).maybeSingle(),supabase.from('posts').select('id,user_id,content,media_url,media_type,created_at,likes(user_id),comments(id)').eq('user_id',id).order('created_at',{ascending:false}).limit(60),supabase.from('reels').select('id,user_id,video_url,caption,created_at,reel_likes(user_id),reel_comments(id)').eq('user_id',id).order('created_at',{ascending:false}).limit(60),supabase.from('follows').select('*',{count:'exact',head:true}).eq('following_id',id),supabase.from('follows').select('*',{count:'exact',head:true}).eq('follower_id',id),session?.user?.id?supabase.from('follows').select('follower_id').eq('follower_id',session.user.id).eq('following_id',id).maybeSingle():Promise.resolve({data:null,error:null})]);if(requestId!==viewedProfileRequestRef.current)return;if(profileResult.error||!profileResult.data){setMessage('Could not load profile: '+(profileResult.error?.message||'Profile not found'));setActiveNav('home');return}if(postsResult.error)setMessage('Could not load user posts: '+postsResult.error.message);if(reelsResult.error)setMessage('Could not load user Reels: '+reelsResult.error.message);setViewedProfile(profileResult.data);setViewedProfilePosts(postsResult.data||[]);setViewedProfileReels(reelsResult.data||[]);setViewedProfileStats({followers:followersResult.count||0,following:followingResult.count||0});setViewedProfileFollowed(!!relationResult.data)}
  async function toggleViewedProfileFollow(){if(!viewedProfile)return;if(!session?.user){setAuthMode('login');setAuthOpen(true);return}const was=viewedProfileFollowed;const {error}=was?await supabase.from('follows').delete().eq('follower_id',session.user.id).eq('following_id',viewedProfile.id):await supabase.from('follows').insert({follower_id:session.user.id,following_id:viewedProfile.id});if(error){setMessage('Could not update follow: '+error.message);return}setViewedProfileFollowed(!was);setViewedProfileStats(v=>({...v,followers:Math.max(0,v.followers+(was?-1:1))}));if(!was){const {error:noticeError}=await supabase.from('notifications').insert({user_id:viewedProfile.id,actor_id:session.user.id,type:'follow'});if(noticeError)setMessage('Followed, but could not send notification.')}}
  async function followPerson(p){if(!session?.user){setAuthMode('login');setAuthOpen(true);return}if(!p?.id||p.id===session.user.id)return;const wasFollowing=!!p.followed;const {error}=wasFollowing?await supabase.from('follows').delete().eq('follower_id',session.user.id).eq('following_id',p.id):await supabase.from('follows').insert({follower_id:session.user.id,following_id:p.id});if(error){setMessage('Could not update follow: '+error.message);return}setPeople(v=>v.map(x=>x.id===p.id?{...x,followed:!wasFollowing}:x));await loadFollowStats();if(!wasFollowing&&p.id!==session.user.id){const {error:noticeError}=await supabase.from('notifications').insert({user_id:p.id,actor_id:session.user.id,type:'follow'});if(noticeError)setMessage('Followed, but could not send notification.')}}
  async function saveProfile(e){e.preventDefault();setSavingProfile(true);const {error}=await supabase.from('profiles').update({username:profileDraft.username.trim(),display_name:profileDraft.display_name.trim(),bio:profileDraft.bio.trim(),updated_at:new Date().toISOString()}).eq('id',session.user.id);if(error)setMessage(error.message);else{const {data}=await supabase.from('profiles').select('*').eq('id',session.user.id).single();setProfile(data);setMessage('Profile saved.')}setSavingProfile(false)}
  async function uploadAvatar(file){const user=session?.user;if(!user){setAuthMode('login');setAuthOpen(true);return}if(!file)return;const extensions={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};const extension=extensions[file.type];if(!extension){setMessage('Choose a JPG, PNG or WebP image.');return}if(file.size>5*1024*1024){setMessage('Profile photo must be 5 MB or smaller.');return}setAvatarUploading(true);const path=user.id+'/'+Date.now()+'-'+Math.random().toString(36).slice(2)+'.'+extension;try{const {error:uploadError}=await supabase.storage.from('avatars').upload(path,file,{contentType:file.type,cacheControl:'3600',upsert:false});if(uploadError)throw uploadError;const {data:{publicUrl}}=supabase.storage.from('avatars').getPublicUrl(path);const {data:updatedProfile,error:updateError}=await supabase.from('profiles').update({avatar_url:publicUrl,updated_at:new Date().toISOString()}).eq('id',user.id).select('*').single();if(updateError){await supabase.storage.from('avatars').remove([path]);throw updateError}setProfile(updatedProfile);setPosts(current=>current.map(post=>post.user_id===user.id?{...post,profiles:{...(post.profiles||{}),avatar_url:publicUrl}}:post));setFollowList(current=>current.map(person=>person.id===user.id?{...person,avatar_url:publicUrl}:person));setConversations(current=>current.map(conversation=>conversation.contact?.id===user.id?{...conversation,contact:{...conversation.contact,avatar_url:publicUrl}}:conversation));setMessage('Profile photo updated successfully.')}catch(error){setMessage('Could not update profile photo: '+(error.message||'Please try again.'))}finally{setAvatarUploading(false)}}

  async function loadPosts() {
    setLoading(true);
    const {data,error} = await supabase.from('posts')
      .select('id,user_id,content,media_url,media_type,created_at,profiles!posts_user_id_fkey(username,display_name,avatar_url),likes(user_id),comments(id,content,created_at,profiles!comments_user_id_fkey(username))')
      .order('created_at',{ascending:false}).limit(30);
    if (error) { setPosts([]); setMessage('Could not load posts: '+error.message); }
    else setPosts(data||[]);
    setLoading(false);
  }

  async function handleAuth(e) {
    e.preventDefault(); setBusy(true); setMessage('');
    try {
      if (authMode==='forgot') {
        const normalizedEmail=normalizeEmail(email);
        if(!normalizedEmail)throw new Error('Enter the email address associated with your account.');
        const {error} = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
          redirectTo: authRedirectUrl()
        });
        if(error) throw error;
        setMessage('If an account exists for this email, a password reset link has been sent.');
        return;
      }
      if (authMode==='recovery') {
        if(password.length<8) throw new Error('Your new password must contain at least 8 characters.'); // كلمة المرور الجديدة يجب أن تكون 8 أحرف على الأقل
        if(password!==confirmPassword) throw new Error('The passwords do not match.');
        const {error} = await supabase.auth.updateUser({password});
        if(error) throw error;
        setPassword(''); setConfirmPassword(''); setAuthOpen(false); setAuthMode('login');
        setMessage('Your password has been updated. You can now sign in with your new password.');
        return;
      }
      if (authMode==='signup') {
        const normalizedEmail=normalizeEmail(email);
        if(password.length<8)throw new Error('Your password must contain at least 8 characters.');
        const {data,error} = await supabase.auth.signUp({email:normalizedEmail,password,options:{data:{username:username.trim()}}});
        if(error) throw error;
        if(data.session) setMessage('Account created successfully.');
        else setMessage('A confirmation email was sent. Open it, then log in.');
      } else {
        const normalizedEmail=normalizeEmail(email);
        const {error} = await supabase.auth.signInWithPassword({email:normalizedEmail,password});
        if(error) throw error;
        setAuthOpen(false); setPassword('');
      }
    } catch(err) { setMessage(authErrorMessage(err)); }
    finally { setBusy(false); }
  }

  async function prepareEditedImage(file){
    if(!file||!file.type.startsWith('image/'))return file;
    const image=new Image();const source=URL.createObjectURL(file);
    try{
      await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=source});
      const rotated=Math.abs(mediaRotation)%180===90;
      const sw=rotated?image.height:image.width,sh=rotated?image.width:image.height;
      let cropW=sw,cropH=sh;
      if(mediaRatio==='1:1'){cropW=cropH=Math.min(sw,sh)}
      else if(mediaRatio==='4:5'){cropW=Math.min(sw,sh*4/5);cropH=cropW*5/4}
      else if(mediaRatio==='16:9'){cropH=Math.min(sh,sw*9/16);cropW=cropH*16/9}
      const canvas=document.createElement('canvas');canvas.width=Math.round(cropW);canvas.height=Math.round(cropH);
      const ctx=canvas.getContext('2d');ctx.save();ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(mediaRotation*Math.PI/180);
      ctx.filter=mediaFilters[mediaFilter]||'none';
      const scale=Math.max(canvas.width/(rotated?image.height:image.width),canvas.height/(rotated?image.width:image.height));
      ctx.drawImage(image,-image.width*scale/2,-image.height*scale/2,image.width*scale,image.height*scale);ctx.restore();
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,file.type==='image/png'?'image/png':'image/jpeg',.92));
      if(!blob)throw new Error('Could not process this image');
      return new File([blob],file.name.replace(/\.[^.]+$/,'')+'-edited.'+(blob.type==='image/png'?'png':'jpg'),{type:blob.type});
    }finally{URL.revokeObjectURL(source)}
  }

  async function prepareEditedVideo(file){
    if(!file||!file.type.startsWith('video/'))return file;
    if(videoTrimStart===0&&videoTrimEnd>=videoDuration&&videoDuration>0)return file;
    if(!videoDuration||videoTrimEnd<=videoTrimStart)throw new Error('Choose a valid video trim range first.');
    const video=document.createElement('video');const source=URL.createObjectURL(file);
    video.src=source;video.playsInline=true;video.preload='auto';
    try{
      await new Promise((resolve,reject)=>{video.onloadedmetadata=resolve;video.onerror=()=>reject(new Error('Could not read this video.'))});
      const capture=video.captureStream||video.mozCaptureStream;
      if(!capture||!window.MediaRecorder)throw new Error('Video trimming is not supported by this browser. Try Chrome on Android.');
      video.currentTime=videoTrimStart;await new Promise(resolve=>{video.onseeked=resolve});
      const stream=capture.call(video);
      const mimeType=MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')?'video/webm;codecs=vp9,opus':'video/webm';
      const recorder=new MediaRecorder(stream,MediaRecorder.isTypeSupported(mimeType)?{mimeType}:undefined);const chunks=[];
      const finished=new Promise((resolve,reject)=>{recorder.ondataavailable=event=>{if(event.data?.size)chunks.push(event.data)};recorder.onerror=()=>reject(new Error('Video export failed. Try a shorter clip.'));recorder.onstop=()=>resolve(new Blob(chunks,{type:recorder.mimeType||'video/webm'}));});
      recorder.start(250);
      const stopAtEnd=()=>{if(video.currentTime>=videoTrimEnd&&recorder.state==='recording'){video.pause();recorder.stop();}};
      video.addEventListener('timeupdate',stopAtEnd);await video.play();
      const blob=await Promise.race([finished,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Video export took too long. Try a shorter clip.')),180000))]);
      video.removeEventListener('timeupdate',stopAtEnd);if(!blob.size)throw new Error('The edited video is empty.');
      return new File([blob],file.name.replace(/\.[^.]+$/,'')+'-edited.webm',{type:blob.type||'video/webm'});
    }finally{video.pause();URL.revokeObjectURL(source);}
  }

  async function createPost(e) {
    e.preventDefault();
    if(!session?.user){setAuthOpen(true);return}
    if(!composer.trim()&&!postMediaFile)return;
    if(postMediaFile&&!mediaReady){setMediaEditorOpen(true);return}
    if(postMediaFile&&!['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime'].includes(postMediaFile.type)){setMessage('Choose a JPG, PNG, WebP, MP4, WebM or MOV file.');return}
    if(postMediaFile&&postMediaFile.size>50*1024*1024){setMessage('Post media exceeds the 50 MB limit.');return}
    setPosting(true);let media_url=null,media_type=null,path=null;
    try{
      if(postMediaFile){const finalMedia=postMediaFile.type.startsWith('image/')?await prepareEditedImage(postMediaFile):await prepareEditedVideo(postMediaFile);if(finalMedia.size>50*1024*1024)throw new Error('Edited media exceeds the 50 MB upload limit. Choose a shorter clip or smaller file.');const safeName=finalMedia.name.replace(/[^a-zA-Z0-9._-]/g,'_');path=session.user.id+'/'+Date.now()+'-'+safeName;const {error:uploadError}=await supabase.storage.from('posts').upload(path,finalMedia,{contentType:finalMedia.type,upsert:false});if(uploadError)throw uploadError;media_url=supabase.storage.from('posts').getPublicUrl(path).data.publicUrl;media_type=finalMedia.type.startsWith('video/')?'video':'image'}
      const {error}=await supabase.from('posts').insert({user_id:session.user.id,content:composer.trim(),media_url,media_type});if(error)throw error;
      setComposer('');setPostMediaFile(null);setMediaReady(false);setMediaEditorOpen(false);const input=document.getElementById('wisal-post-file');if(input)input.value='';await loadPosts();setMessage('Your post has been published.');
    }catch(error){if(path)await supabase.storage.from('posts').remove([path]);setMessage('Could not publish post: '+(error.message||'Unknown error'))}finally{setPosting(false)}
  }

  async function deletePost(post){if(!session?.user||post.user_id!==session.user.id)return;const {error}=await supabase.from('posts').delete().eq('id',post.id).eq('user_id',session.user.id);if(error){setMessage('Could not delete post: '+error.message);return}if(post.media_url){const marker='/storage/v1/object/public/posts/';const index=post.media_url.indexOf(marker);if(index>=0){const path=decodeURIComponent(post.media_url.slice(index+marker.length));await supabase.storage.from('posts').remove([path])}}setPostMenuId(null);await loadPosts();await loadSavedPosts();setMessage('Post deleted.')}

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

  const displayName = profile?.display_name || profile?.username || session?.user?.email?.split('@')[0] || 'Guest';
  const postList = useMemo(()=>posts,[posts]);

  return <div className="app-shell">
    <a className="skip-to-content" href="#main-content">Skip to main content</a>
    <header className="topbar">
      <a className="brand" href="#" onClick={()=>setActiveNav('home')}><span className="brand-mark">W</span><span>Wisal</span></a>
      <form className="top-search" role="search" onSubmit={e=>{e.preventDefault();setActiveNav("search")}}><Icon name="search"/><input value={searchTerm} onChange={e=>setSearchTerm(e.target.value)} placeholder="Search Wisal..." aria-label="Search"/><button type="submit" aria-label="Go" >Search</button></form>
      <div className="top-actions">
        <button type="button" className={`top-notifications ${activeNav==='heart'?'active':''}`} onClick={()=>{if(!session){setAuthMode('login');setAuthOpen(true);return;}setActiveNav('heart')}} aria-label="Notifications" title="Notifications">
          <Icon name="bell"/>
          {unreadNotificationCount>0&&<i className="nav-count" aria-label={`${unreadNotificationCount} unread notifications`}>{unreadNotificationCount>99?'99+':unreadNotificationCount}</i>}
        </button>
        {session ? <button className="profile-chip" onClick={()=>setActiveNav('user')}><Avatar name={displayName} url={profile?.avatar_url}/><span>{displayName}</span></button> : <button className="btn btn-primary" onClick={()=>{setAuthMode('login');setAuthOpen(true)}}>Log In</button>}
      </div>
    </header>

    <div className="layout">
      <aside className="sidebar">
        <nav>
          {[['home','Home'],['communities','Communities'],['ai','Wisal AI'],['reels','Reels'],['search','Explore'],['send','Messages'],['heart','Notifications'],['saved','Saved'],['profile','Profile']].map(([id,label])=><button key={id} className={activeNav===id?'nav-item active':'nav-item'} onClick={()=>{if((id==='profile'||id==='user'||id==='send'||id==='heart'||id==='saved')&&!session){setAuthMode('login');setAuthOpen(true);return}setActiveNav(id==='profile'?'user':id)}}>{id==='ai'?<span className="nav-ai-icon">✦</span>:<Icon name={id==='profile'?'user':id}/>}<span>{label}</span>{id==='heart'&&unreadNotificationCount>0&&<i className="nav-count" aria-label={`${unreadNotificationCount} unread notifications`}>{unreadNotificationCount>99?'99+':unreadNotificationCount}</i>}</button>)}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note"><span className="note-spark">✦</span><strong>Your space, your story</strong><p>Share your moments and stay connected.</p></div>
          {session && <button className="nav-item muted" onClick={()=>supabase.auth.signOut()}><Icon name="logout"/><span>Sign Out</span></button>}
        </div>
      </aside>

      <main className="feed-column" id="main-content" tabIndex={-1}>
        {activeNav==='communities' ? <CommunitiesView data={recommendations} loading={recommendationsLoading} onRefresh={loadRecommendations} onJoin={joinCommunity} session={session} onRequireAuth={()=>{setAuthMode('login');setAuthOpen(true)}}/> : activeNav==='ai' ? <WisalAIView session={session} onRequireAuth={()=>{setAuthMode('login');setAuthOpen(true)}}/> : activeNav==='saved' ? <section className='page-panel'><h2>Saved posts</h2>{savedPosts.length?savedPosts.map(post=><article className='post-card' key={post.id}><div className='post-head'><div className='author'><Avatar name={post.profiles?.display_name||post.profiles?.username} url={post.profiles?.avatar_url}/><div><strong>{post.profiles?.display_name||post.profiles?.username||'Wisal member'}</strong><small>@{post.profiles?.username||'wisal_member'} · {timeAgo(post.created_at)}</small></div></div><button className='icon-button' onClick={()=>toggleSavePost(post)} aria-label='Remove from saved'><Icon name='bookmark'/></button></div><p className='post-content'>{post.content}</p>{post.media_url&&(post.media_type==='video'?<video className='post-media' src={post.media_url} controls playsInline preload='metadata'/>:<img className='post-media' src={post.media_url} alt='Post attachment'/>)}<button className='action' onClick={()=>sharePost(post)}><Icon name='send'/><span>Share</span></button></article>):<p className='empty-state'>You haven't saved any posts yet.</p>}</section> : activeNav==='reels' ? <ReelsView onMessage={setMessage} session={session} createRequest={createReelRequest} onRequireAuth={()=>{setAuthMode('login');setAuthOpen(true)}}/> : activeNav==='search' ? <ExploreView people={people} term={searchTerm} setTerm={setSearchTerm} onFollow={followPerson} onChat={openChat} loading={peopleLoading}/> : activeNav==='heart' ? <NotificationsView items={notifications} unreadCount={unreadNotificationCount} onMarkRead={markNotificationsRead}/> : activeNav==='send' ? <div className='messages-route-placeholder'/> : activeNav==='public-profile' ? (viewedProfile ? <section className='public-profile-page'>
          <div className='public-profile-topbar'><button className='public-back-btn' onClick={()=>setActiveNav('home')} aria-label='Back to feed'>‹</button><div><strong>{viewedProfile.username||'Wisal member'}</strong><small>Wisal profile</small></div><button className='public-more-btn' onClick={()=>{if(navigator.share)navigator.share({title:'Wisal profile',url:window.location.href}).catch(()=>{});else if(navigator.clipboard)navigator.clipboard.writeText(window.location.href).then(()=>setMessage('Profile link copied.'))}}>•••</button></div>
          <div className='public-profile-summary'><div className='public-avatar-wrap'><Avatar name={viewedProfile.display_name||viewedProfile.username} url={viewedProfile.avatar_url} size='xl'/><span className='public-avatar-glow'></span></div><div className='public-profile-stats'><div><b>{viewedProfilePosts.length}</b><span>Posts</span></div><button type='button' onClick={()=>openFollowList('followers',viewedProfile.id)}><b>{viewedProfileStats.followers}</b><span>Followers</span></button><button type='button' onClick={()=>openFollowList('following',viewedProfile.id)}><b>{viewedProfileStats.following}</b><span>Following</span></button></div></div>
          <div className='public-profile-bio'><h2>{viewedProfile.display_name||viewedProfile.username||'Wisal member'}</h2><span className='public-username'>@{viewedProfile.username||'member'}</span><p>{viewedProfile.bio||'Welcome to my Wisal profile.'}</p></div>
          <div className='public-profile-actions'><button className={viewedProfileFollowed?'public-following-btn':'public-follow-btn'} onClick={toggleViewedProfileFollow}>{viewedProfileFollowed?'Following':'Follow'}</button><button className='public-message-btn' onClick={()=>openChat(viewedProfile)}>Message</button><button className='public-action-icon' onClick={()=>{if(navigator.clipboard)navigator.clipboard.writeText(window.location.href).then(()=>setMessage('Profile link copied.'))}} aria-label='Share profile'><Icon name='send'/></button></div>
          <div className='public-profile-tabs'><button type='button' className={viewedProfileTab==='posts'?'active':''} onClick={()=>setViewedProfileTab('posts')}><Icon name='grid'/> <b>POSTS</b></button><button type='button' className={viewedProfileTab==='reels'?'active':''} onClick={()=>setViewedProfileTab('reels')}><Icon name='reels'/> <b>REELS</b></button></div>
          {viewedProfileTab==='posts' ? (viewedProfilePosts.length?<div className='public-profile-grid'>{viewedProfilePosts.map(p=><article className='public-profile-tile' key={p.id}>{p.media_url?(p.media_type==='video'?<video src={p.media_url} muted playsInline preload='metadata'/>:<img src={p.media_url} alt='Post'/>):<div className='public-text-tile'><p>{p.content}</p></div>}<div className='public-tile-hover'><span>♥ {p.likes?.length||0}</span><span>▢ {p.comments?.length||0}</span></div>{p.media_type==='video'&&<i className='public-video-mark'>▶</i>}</article>)}</div>:<div className='public-profile-empty'><div className='public-empty-icon'><Icon name='camera'/></div><h3>No posts yet</h3><p>When this member shares photos and videos, they will appear here.</p></div>) : (viewedProfileReels.length?<div className='public-profile-grid public-reels-grid'>{viewedProfileReels.map(reel=><article className='public-profile-tile public-reel-tile' key={reel.id}><video src={reel.video_url} controls playsInline preload='metadata'/><div className='public-tile-hover'><span>♥ {reel.reel_likes?.length||0}</span><span>▢ {reel.reel_comments?.length||0}</span></div><i className='public-video-mark'>▶</i>{reel.caption&&<span className='public-reel-caption'>{reel.caption}</span>}</article>)}</div>:<div className='public-profile-empty'><div className='public-empty-icon'><Icon name='reels'/></div><h3>No Reels yet</h3><p>Short videos shared by this member will appear here.</p></div>)}
        </section> : <div className='loading-card'>Loading profile…</div>) : activeNav==='user' ? (session ? <ProfileView draft={profileDraft} setDraft={setProfileDraft} onSave={saveProfile} busy={savingProfile} email={session.user.email} profile={profile} posts={posts} followStats={followStats} onOpenFollowList={openFollowList} onUploadAvatar={uploadAvatar} avatarUploading={avatarUploading}/> : <section className='page-panel'>Log in to view your profile.</section>) : <><section className="home-welcome">
          <div className="home-welcome-copy"><span className="home-eyebrow">YOUR COMMUNITY, YOUR MOMENTS</span><h1>Welcome to <span>Wisal</span></h1><p>Discover stories, share what matters, and stay close to your community.</p></div>
          <div className="home-welcome-actions"><button type="button" className="btn btn-primary" onClick={()=>{if(!session){setAuthMode('login');setAuthOpen(true);return;}setActiveNav('reels');setCreateReelRequest(value=>value+1)}}><Icon name="plus"/> Create video</button><button type="button" className="btn btn-outline" onClick={()=>setActiveNav('search')}><Icon name="search"/> Explore people</button></div>
        </section><section className="stories-card"><div className="section-heading"><h2>Stories</h2><button onClick={()=>loadStories()}>Refresh</button></div><div className="stories-list"><button className="story" onClick={()=>{if(!session){setAuthMode('login');setAuthOpen(true)}else document.getElementById('wisal-story-file')?.click()}}><span className="story-ring own"><span>+</span></span><small>Your story</small></button>{Array.from(new Map(stories.map(s=>[s.user_id,stories.filter(item=>item.user_id===s.user_id)])).values()).map(group=>{const s=group[0];return <button key={s.user_id} className="story" onClick={()=>setSelectedStory(group[0])}><span className="story-ring"><Avatar name={s.profiles?.display_name||s.profiles?.username} url={s.profiles?.avatar_url}/></span><small>{s.profiles?.username||s.profiles?.display_name||'Member'}</small><em>{group.length}</em></button>})}</div>{session&&<input id="wisal-story-file" className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" onChange={e=>setStoryFile(e.target.files?.[0]||null)}/>}</section>

        <section className="composer-card">
          <div className="composer-top"><Avatar name={displayName} url={profile?.avatar_url} size="lg"/><textarea aria-label="Write a post" value={composer} onChange={e=>setComposer(e.target.value)} placeholder={session?"What’s on your mind?":"Share your thoughts with the Wisal community…"} rows="2"/></div>
          {postMediaFile&&<div className="post-file-preview">{postMediaFile.type.startsWith('video/')?'Video selected: ':'Image selected: '}{postMediaFile.name}<button type="button" onClick={()=>setMediaEditorOpen(true)}>Edit media</button><button type="button" onClick={()=>{setPostMediaFile(null);setMediaReady(false);const input=document.getElementById('wisal-post-file');if(input)input.value=''}}>Remove</button></div>}
          <div className="composer-bottom"><label className="composer-attach" htmlFor="wisal-post-file"><Icon name="plus"/> Photo / video</label><input id="wisal-post-file" className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime" onChange={e=>{const file=e.target.files?.[0]||null;setPostMediaFile(file);setMediaReady(false);setMediaFilter('none');setMediaRotation(0);setMediaRatio('original');setVideoTrimStart(0);setVideoTrimEnd(0);setVideoDuration(0);if(file)setMediaEditorOpen(true)}}/><span className="composer-hint">Like, share and more 🤍</span><button className="btn btn-primary" disabled={posting||(!composer.trim()&&!postMediaFile)||(!!postMediaFile&&!mediaReady)} onClick={createPost}>{posting?'Publishing…':<><Icon name="send"/> Post</>}</button></div>
        </section>

        {session?.user&&<RecommendationsPanel data={recommendations} loading={recommendationsLoading} onRefresh={loadRecommendations} onFollow={async person=>{await followPerson({...person,followed:false});await loadRecommendations();}} onOpenProfile={openProfile} onOpenPost={openRecommendedPost} onJoin={joinCommunity}/>}

        <div className="feed-title"><h2>Latest posts</h2><span>See what's new</span></div>
        {loading ? <div className="loading-card"><span className="spinner"/> Loading posts…</div> : postList.length===0 ? <div className="empty-state"><strong>No posts yet</strong><p>Be the first to post in the Wisal community.</p></div> : postList.map(post=>{
          const author=post.profiles?.display_name||post.profiles?.username||'Wisal member';
          const isLiked=liked[post.id] ?? post.likes?.some(l=>l.user_id===session?.user?.id);
          return <article className="post-card" id={'post-'+post.id} key={post.id}>
            <div className="post-head"><button type="button" className="author profile-author-button" onClick={()=>openProfile(post.user_id)}><Avatar name={author} url={post.profiles?.avatar_url}/><span><strong>{author}</strong><small>@{post.profiles?.username||'wisal_member'} · {timeAgo(post.created_at)}</small></span></button><div className="post-menu-wrap"><button className="icon-button" aria-label="More" onClick={()=>setPostMenuId(postMenuId===post.id?null:post.id)}><Icon name="more"/></button>{postMenuId===post.id&&<div className="post-menu"><button onClick={()=>{sharePost(post);setPostMenuId(null)}}>Copy / share post</button><button onClick={()=>{toggleSavePost(post);setPostMenuId(null)}}>{savedPostIds.includes(post.id)?'Remove from saved':'Save post'}</button>{post.user_id===session?.user?.id&&<button className="danger" onClick={()=>deletePost(post)}>Delete post</button>}</div>}</div></div>
            <p className="post-content">{post.content}</p>
            {post.media_url&&(post.media_type==='video'?<video className="post-media" src={post.media_url} controls playsInline preload="metadata"/>:<img className="post-media" src={post.media_url} alt="Post attachment"/>)}
            <div className="post-stats"><span>{post.likes?.length||0} Like</span><button onClick={()=>setOpenComments(openComments===post.id?null:post.id)}>{post.comments?.length||0} Comment</button></div>
            <div className="post-actions"><button className={isLiked?'action liked':'action'} onClick={()=>toggleLike(post)}><Icon name="heart"/><span>{isLiked?'Liked':'Like'}</span></button><button className="action" onClick={()=>setOpenComments(openComments===post.id?null:post.id)}><Icon name="comment"/><span>Comment</span></button><button className="action" onClick={()=>sharePost(post)}><Icon name="send"/><span>Share</span></button><button className={savedPostIds.includes(post.id)?'action save saved':'action save'} onClick={()=>toggleSavePost(post)} aria-label={savedPostIds.includes(post.id)?'Remove from saved':'Save post'}><Icon name="bookmark"/><span>{savedPostIds.includes(post.id)?'Saved':'Save'}</span></button></div>
            {openComments===post.id&&<div className="comments-area">{(post.comments||[]).map(c=><p key={c.id}><b>@{c.profiles?.username||'Member'}</b> {c.content}</p>)}{<div className="comment-input"><input value={commentText[post.id]||''} onChange={e=>setCommentText(v=>({...v,[post.id]:e.target.value}))} placeholder="Write a comment…"/><button onClick={()=>addComment(post)}>Send</button></div>}</div>}
          </article>
        })}</>}
      <div className="messages-persistent-host" style={{display:activeNav==='send'?'block':'none'}}><MessagesView people={people} conversations={conversations} selected={selectedChat} items={chatMessages} draft={chatDraft} setDraft={setChatDraft} onSelect={openChat} onSend={sendChat} me={session?.user?.id} callerName={profile?.display_name||profile?.username||session?.user?.email?.split('@')[0]||'Wisal member'} onIncomingCallChange={setIncomingCallPrompt} onCallUiChange={setActiveCallUi} onCallAccepted={call=>{const person=people.find(p=>p.id===call.from)||{id:call.from,display_name:call.fromName,username:call.fromName};openChat(person);setActiveNav('send')}}/></div>
      </main>

      <aside className="right-column">
        <section className="profile-summary"><div className="summary-cover"/><div className="summary-body"><Avatar name={displayName} url={profile?.avatar_url} size="xl"/><strong>{displayName}</strong><span>@{profile?.username||'Join_Wisal'}</span><div className="summary-stats"><div><b>{posts.filter(p=>p.user_id===session?.user?.id).length}</b><small>My posts</small></div><button type="button" className="summary-stat-button" onClick={()=>openFollowList('followers')}><b>{followStats.followers}</b><small>Followers</small></button><button type="button" className="summary-stat-button" onClick={()=>openFollowList('following')}><b>{followStats.following}</b><small>Following</small></button></div><button className="btn btn-outline" onClick={()=>session?setActiveNav('user'):setAuthOpen(true)}>{session?'View profile':'Join Wisal'}</button></div></section>
        <section className="suggestions"><div className="section-heading"><h2>Suggested for you</h2><button onClick={()=>setActiveNav('search')}>See all</button></div>{people.filter(p=>!p.followed).slice(0,3).map(p=><div className="suggestion" key={p.id}><Avatar name={p.display_name||p.username} url={p.avatar_url} size="sm"/><div><b>{p.display_name||p.username||'Wisal member'}</b><small>@{p.username||'wisal_member'}</small></div><button onClick={()=>followPerson(p)}>Follow</button></div>)}{!people.filter(p=>!p.followed).length&&<p className="empty-suggestions">No new suggestions right now.</p>}</section>
        <div className="footer-links">About · Privacy · Help<br/>© 2026 Wisal</div>
      </aside>
    </div>

    <nav className="mobile-nav" aria-label="Main navigation">
      <button type="button" className={activeNav==='home'?'active':''} aria-current={activeNav==='home'?'page':undefined} onClick={()=>setActiveNav('home')} aria-label="Home"><Icon name="home"/><small>Home</small></button>
      <button type="button" className={activeNav==='communities'?'active':''} aria-current={activeNav==='communities'?'page':undefined} onClick={()=>setActiveNav('communities')} aria-label="Communities"><Icon name="users"/><small>Communities</small></button>
      <button type="button" className={`mobile-nav-create ${activeNav==='reels'?'active':''}`} aria-current={activeNav==='reels'?'page':undefined} onClick={()=>{if(!session){setAuthMode('login');setAuthOpen(true);return;}setActiveNav('reels');setCreateReelRequest(value=>value+1);}} aria-label="Create video"><Icon name="plus"/><small>Create</small></button>
      <button type="button" className={activeNav==='send'?'active':''} aria-current={activeNav==='send'?'page':undefined} onClick={()=>{if(!session){setAuthMode('login');setAuthOpen(true);return;}setActiveNav('send')}} aria-label="Inbox"><Icon name="message-circle"/><small>Inbox</small></button>
      <button type="button" className={activeNav==='user'?'active':''} aria-current={activeNav==='user'?'page':undefined} onClick={()=>{if(!session){setAuthMode('login');setAuthOpen(true);return;}setActiveNav('user')}} aria-label="Profile"><Icon name="user"/><small>Profile</small></button>
    </nav>

    {activeCallUi&&(activeNav!=='send'||!selectedChat)&&<div className="modal-backdrop wisal-global-call"><section className="wisal-call-panel" onClick={e=>e.stopPropagation()}><div className="wisal-call-videos">{activeCallUi.callMode==='video'&&<><video ref={globalRemoteVideoRef} autoPlay playsInline className="wisal-remote-video"/><video ref={globalLocalVideoRef} autoPlay muted playsInline className="wisal-local-video"/></>}{activeCallUi.callMode==='audio'&&<div className="wisal-audio-avatar"><Avatar name={displayName} url={profile?.avatar_url} size="xl"/></div>}</div><b>{activeCallUi.callMode==='video'?'Video call':'Voice call'}</b><span>{activeCallUi.callStatus||'Connecting…'}</span><div className="wisal-call-controls">{activeCallUi.callMode==='video'&&<button onClick={activeCallUi.toggleCamera}>{activeCallUi.cameraOn?'Camera off':'Camera on'}</button>}<button onClick={activeCallUi.toggleMute}>{activeCallUi.muted?'Unmute':'Mute'}</button><button className="decline" onClick={activeCallUi.endCall}>End call</button></div></section></div>}
    {incomingCallPrompt&&(activeNav!=='send'||!selectedChat)&&<div className="modal-backdrop wisal-global-incoming" onClick={()=>incomingCallPrompt.decline()}><section className="wisal-call-panel" onClick={e=>e.stopPropagation()}><div className="wisal-call-avatar"><Avatar name={incomingCallPrompt.call.fromName||'Wisal member'} size="xl"/></div><b>Incoming {incomingCallPrompt.call.mode==='video'?'video':'voice'} call</b><span>{incomingCallPrompt.call.fromName||'Wisal member'}</span><div className="wisal-call-controls"><button className="accept" onClick={()=>incomingCallPrompt.accept()}>Accept</button><button className="decline" onClick={()=>incomingCallPrompt.decline()}>Decline</button></div></section></div>}
    {followListMode&&<div className="modal-backdrop" onClick={()=>setFollowListMode(null)}><section className="follow-list-modal" onClick={e=>e.stopPropagation()}><div className="follow-list-heading"><h2>{followListMode==='followers'?'Followers':'Following'}</h2><button className="modal-close" onClick={()=>setFollowListMode(null)} aria-label="Close"><Icon name="close"/></button></div>{followListLoading?<div className="loading-card">Loading…</div>:followList.length===0?<p className="empty-state">No {followListMode} yet.</p>:followList.map(person=><div className="person-row" key={person.id}><Avatar name={person.display_name||person.username} url={person.avatar_url}/><div><b>{person.display_name||person.username||'Wisal member'}</b><small>@{person.username||'wisal_member'}</small></div><button onClick={()=>{setActiveNav('send');openChat(person);setFollowListMode(null)}}>Message</button></div>)}</section></div>}
    {selectedStory&&<div className="modal-backdrop story-backdrop" onClick={()=>setSelectedStory(null)}><section className="story-viewer story-viewer-pro" onClick={e=>e.stopPropagation()}><div className="story-progress">{stories.filter(s=>s.user_id===selectedStory.user_id).map(s=><span key={s.id} className={s.id===selectedStory.id?'current':new Date(s.created_at)<new Date(selectedStory.created_at)?'done':''}><i/></span>)}</div><div className="story-viewer-head"><Avatar name={selectedStory.profiles?.display_name||selectedStory.profiles?.username} url={selectedStory.profiles?.avatar_url}/><div><b>{selectedStory.profiles?.display_name||selectedStory.profiles?.username||'Wisal member'}</b><small>{timeAgo(selectedStory.created_at)}</small></div><button className="story-close" onClick={()=>setSelectedStory(null)} aria-label="Close"><Icon name="close"/></button></div><button className="story-hit prev" aria-label="Previous story" onClick={()=>{const g=stories.filter(s=>s.user_id===selectedStory.user_id);const i=g.findIndex(s=>s.id===selectedStory.id);if(i>0)setSelectedStory(g[i-1])}}/><div className="story-media">{selectedStory.media_type==='video'?<video src={selectedStory.media_url} controls autoPlay playsInline onEnded={()=>{
        const group=stories.filter(s=>s.user_id===selectedStory.user_id);
        const index=group.findIndex(s=>s.id===selectedStory.id);
        setSelectedStory(index>=0&&index<group.length-1?group[index+1]:null);
      }}/>:<img src={selectedStory.media_url} alt="Wisal story"/>}{selectedStory.caption&&<p>{selectedStory.caption}</p>}</div><button className="story-hit next" aria-label="Next story" onClick={()=>{const g=stories.filter(s=>s.user_id===selectedStory.user_id);const i=g.findIndex(s=>s.id===selectedStory.id);if(i<g.length-1)setSelectedStory(g[i+1]);else setSelectedStory(null)}}/></section></div>}
    {message&&<div className="toast" role="status"><span>{message}</span><button onClick={()=>setMessage('')}><Icon name="close"/></button></div>}

    {storyFile&&<div className="modal-backdrop story-creator-backdrop" onClick={()=>{setStoryFile(null);setStoryCaption('')}}><form className="story-creator" role="dialog" aria-modal="true" aria-label="Create story" onClick={e=>e.stopPropagation()} onSubmit={publishStory}><header><button type="button" onClick={()=>{setStoryFile(null);setStoryCaption('')}} aria-label="Close">×</button><div><span>WISAL STORY</span><b>Preview & share</b></div><small>{storyFile.type.startsWith('video/')?'VIDEO':'PHOTO'}</small></header><div className="story-creator-preview">{storyFile.type.startsWith('video/')?<video src={storyPreviewUrl} controls playsInline/>:<img src={storyPreviewUrl} alt="Story preview"/>}{storyCaption&&<p>{storyCaption}</p>}</div><div className="story-creator-tools"><label htmlFor="wisal-story-caption">Add text to your story</label><textarea id="wisal-story-caption" value={storyCaption} onChange={e=>setStoryCaption(e.target.value)} placeholder="Write something… use emojis too" maxLength="180" rows="2"/><small>{storyCaption.length}/180 · visible for 24 hours</small></div><footer><button type="button" className="btn btn-outline" onClick={()=>{setStoryFile(null);setStoryCaption('');const input=document.getElementById('wisal-story-file');if(input)input.value=''}}>Discard</button><button type="submit" className="btn btn-primary" disabled={storyBusy}>{storyBusy?'Sharing…':'Share to story ↗'}</button></footer></form></div>}
    {mediaEditorOpen&&postMediaFile&&<div className="modal-backdrop media-editor-backdrop"><section ref={mediaDialogRef} className="media-editor" role="dialog" aria-modal="true" aria-label="Wisal media studio" tabIndex={-1}><header><button type="button" aria-label="Close media studio" onClick={()=>setMediaEditorOpen(false)}>×</button><div><span className="eyebrow">WISAL CREATOR</span><h2>Media studio</h2></div><button type="button" onClick={()=>{setMediaReady(true);setMediaEditorOpen(false)}}>Done</button></header><div className="media-editor-preview">{postMediaFile.type.startsWith('video/')?<video key={mediaPreviewUrl} src={mediaPreviewUrl} controls playsInline onLoadedMetadata={e=>{setVideoDuration(e.currentTarget.duration||0);setVideoTrimEnd(e.currentTarget.duration||0)}}/>:<img src={mediaPreviewUrl} alt="Media preview" style={{filter:mediaFilters[mediaFilter],transform:'rotate('+mediaRotation+'deg)',aspectRatio:mediaRatio==='original'?'auto':mediaRatio==='1:1'?'1 / 1':mediaRatio==='4:5'?'4 / 5':'16 / 9',objectFit:'cover'}}/>}</div>{postMediaFile.type.startsWith('image/')?<><div className="media-editor-section-title">Filters</div><div className="media-editor-tools">{Object.keys(mediaFilters).map(f=><button type="button" className={mediaFilter===f?'active':''} onClick={()=>setMediaFilter(f)}>{f==='none'?'Original':f}</button>)}</div><div className="media-editor-section-title">Crop & rotate</div><div className="media-editor-tools">{['original','1:1','4:5','16:9'].map(ratio=><button type="button" className={mediaRatio===ratio?'active':''} onClick={()=>setMediaRatio(ratio)}>{ratio}</button>)}<button type="button" onClick={()=>setMediaRotation(v=>(v+90)%360)}>↻ Rotate</button></div></>:<><div className="media-editor-section-title">Trim video</div><p className="media-editor-note">Choose the start and end points. Wisal will export only the selected section before publishing.</p><div className="media-trim-times"><label>Start <b>{videoTrimStart.toFixed(1)}s</b><input type="range" min="0" max={Math.max(videoDuration,0.1)} step="0.1" value={Math.min(videoTrimStart,Math.max(videoDuration,0))} onChange={e=>setVideoTrimStart(Math.min(Number(e.target.value),Math.max(0,videoTrimEnd-0.2)))}/></label><label>End <b>{videoTrimEnd.toFixed(1)}s</b><input type="range" min="0.1" max={Math.max(videoDuration,0.1)} step="0.1" value={Math.min(videoTrimEnd,Math.max(videoDuration,0.1))} onChange={e=>setVideoTrimEnd(Math.max(Number(e.target.value),videoTrimStart+0.2))}/></label></div><div className="media-editor-tools"><button type="button" onClick={()=>{setVideoTrimStart(0);setVideoTrimEnd(videoDuration)}}>Use full video</button><span>{videoDuration?Math.max(0,videoTrimEnd-videoTrimStart).toFixed(1)+'s selected':'Loading video…'}</span></div></>}<button className="btn btn-primary media-editor-done" type="button" disabled={postMediaFile.type.startsWith('video/')&&(!videoDuration||videoTrimEnd<=videoTrimStart)} onClick={()=>{setMediaReady(true);setMediaEditorOpen(false)}}>Use edited media</button></section></div>}
    {authOpen&&<div className="modal-backdrop" onClick={()=>setAuthOpen(false)}><section className="auth-modal instagram-auth" onClick={e=>e.stopPropagation()}><button className="modal-close" aria-label="Close" onClick={()=>setAuthOpen(false)}><Icon name="close"/></button><div className="auth-brand-lockup"><span className="auth-brand-icon">W</span><strong>Wisal</strong></div><h2>{authMode==='login'?'Log In to Wisal':authMode==='signup'?'Create an account':authMode==='forgot'?'Reset your password':'Choose a new password'}</h2><p className="auth-subtitle">{authMode==='login'?'Follow friends and share everyday moments.':authMode==='signup'?'Join Wisal and start sharing your moments.':authMode==='forgot'?'Enter your account email and we will send a secure reset link.':'Set a new password for your Wisal account.'}</p><form onSubmit={handleAuth}>{authMode==='signup'&&<label>Username<input required value={username} onChange={e=>setUsername(e.target.value)} placeholder="Username" autoComplete="username"/></label>}{authMode!=='recovery'&&<label>Email<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="Email" autoComplete="email"/></label>}{(authMode==='login'||authMode==='signup'||authMode==='recovery')&&<label>{authMode==='recovery'?'New password':'Password'}<input required minLength={authMode==='login'?6:8} type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder={authMode==='recovery'?'New password':'Password'} autoComplete={authMode==='login'?'current-password':'new-password'}/></label>}{authMode==='recovery'&&<label>Confirm new password<input required minLength="8" type="password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} placeholder="Confirm new password" autoComplete="new-password"/></label>}<button className="btn btn-primary full auth-submit" disabled={busy}>{busy?'Please wait…':authMode==='login'?'Log In':authMode==='signup'?'Sign up':authMode==='forgot'?'Send reset link':'Update password'}</button></form>{authMode==='login'&&<div className="auth-forgot-row"><button type="button" onClick={()=>{setAuthMode('forgot');setPassword('');setMessage('')}}>Forgot password?</button></div>}{message&&<p className="auth-message">{message}</p>}{authMode==='login'||authMode==='signup'?<><div className="auth-divider"><span>OR</span></div><div className="auth-switch">{authMode==='login'?"Don't have an account?":"Already have an account?"} <button onClick={()=>{setAuthMode(authMode==='login'?'signup':'login');setMessage('')}}>{authMode==='login'?'Create an account':'Log In'}</button></div></>:<div className="auth-switch"><button onClick={()=>{setAuthMode('login');setPassword('');setConfirmPassword('');setMessage('')}}>Back to Log In</button></div>}<p className="auth-terms">By continuing, you agree to join the Wisal community.</p></section></div>}
  </div>;
}