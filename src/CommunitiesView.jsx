import React from 'react';

export default function CommunitiesView({data,loading,onRefresh,onJoin,onRequireAuth,signedIn}) {
  const communities = data?.communities || [];
  return <section className="communities-page">
    <header className="communities-heading">
      <div><span className="eyebrow">FIND YOUR PEOPLE</span><h1>Communities</h1><p>Discover spaces built around the things you care about.</p></div>
      <button type="button" className="btn btn-outline" onClick={onRefresh} disabled={loading}>{loading?'Refreshing…':'Refresh'}</button>
    </header>
    {loading && !data ? <div className="loading-card">Loading communities…</div>
      : communities.length ? <div className="communities-grid">{communities.map(community=><article className="community-card" key={community.id}><div className="community-card-mark">✦</div><div className="community-card-copy"><h2>{community.name}</h2><p>{community.description || 'A place to connect with people who share your interests.'}</p><small>{community.reason || (signedIn?'Suggested for you':'Public community')}</small></div><button type="button" className="btn btn-primary" onClick={()=>signedIn?onJoin(community):onRequireAuth()}>{signedIn?'Join community':'Log in to join'}</button></article>)}</div>
      : <div className="communities-empty"><div className="communities-symbol">◎</div><h2>No communities available</h2><p>Check back later for communities to explore.</p><button className="btn btn-outline" onClick={onRefresh}>Try again</button></div>}
  </section>;
}
