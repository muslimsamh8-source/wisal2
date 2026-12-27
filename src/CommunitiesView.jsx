import React from 'react';

export default function CommunitiesView({data,loading,onRefresh,onJoin,onRequireAuth,signedIn}) {
  const communities = data?.communities || [];
  return <section className="communities-page">
    <header className="communities-heading">
      <div><span className="eyebrow">FIND YOUR PEOPLE</span><h1>Communities</h1><p>Discover spaces built around the things you care about.</p></div>
      {signedIn && <button type="button" className="btn btn-outline" onClick={onRefresh} disabled={loading}>{loading?'Refreshing…':'Refresh'}</button>}
    </header>
    {!signedIn ? <div className="communities-empty"><div className="communities-symbol">◎</div><h2>Find your community</h2><p>Sign in to discover groups, meet people and join conversations around your interests.</p><button className="btn btn-primary" onClick={onRequireAuth}>Log in to explore</button></div>
      : loading && !data ? <div className="loading-card">Loading communities…</div>
      : communities.length ? <div className="communities-grid">{communities.map(community=><article className="community-card" key={community.id}><div className="community-card-mark">✦</div><div className="community-card-copy"><h2>{community.name}</h2><p>{community.description || 'A place to connect with people who share your interests.'}</p><small>{community.reason || 'Suggested for you'}</small></div><button type="button" className="btn btn-primary" onClick={()=>onJoin(community)}>Join community</button></article>)}</div>
      : <div className="communities-empty"><div className="communities-symbol">◎</div><h2>No suggestions right now</h2><p>Check back later for communities that match your interests.</p><button className="btn btn-outline" onClick={onRefresh}>Try again</button></div>}
  </section>;
}
