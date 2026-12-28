"""Writes extension/rules/*.json from the hand-picked domain lists below."""
import json,pathlib
L={
"ads":"""doubleclick.net googlesyndication.com googleadservices.com adservice.google.com amazon-adsystem.com adnxs.com
rubiconproject.com pubmatic.com openx.net criteo.com criteo.net taboola.com outbrain.com casalemedia.com indexww.com
smartadserver.com adform.net sovrn.com lijit.com sharethrough.com triplelift.com 3lift.com media.net teads.tv
yieldmo.com gumgum.com bidswitch.net contextweb.com advertising.com adcolony.com applovin.com moatads.com mgid.com
revcontent.com propellerads.com popads.net popcash.net adsterra.com exoclick.com infolinks.com buysellads.com
carbonads.com undertone.com spotxchange.com yieldlab.net improvedigital.com 33across.com adroll.com zedo.com
serving-sys.com flashtalking.com innovid.com adsrvr.org mathtag.com turn.com rlcdn.com""",
"trackers":"""google-analytics.com googletagmanager.com hotjar.com mixpanel.com amplitude.com segment.io scorecardresearch.com
quantserve.com quantcount.com fullstory.com mouseflow.com crazyegg.com clarity.ms bat.bing.com chartbeat.com
chartbeat.net mc.yandex.ru bluekai.com demdex.net krxd.net omtrdc.net everesttech.net tapad.com id5-sync.com
connect.facebook.net analytics.tiktok.com px.ads.linkedin.com snap.licdn.com sc-static.net ct.pinterest.com
analytics.twitter.com static.ads-twitter.com parsely.com luckyorange.com inspectlet.com statcounter.com
branch.io kochava.com appsflyer.com heapanalytics.com""",
"social":"""platform.twitter.com platform.linkedin.com assets.pinterest.com addthis.com sharethis.com addtoany.com
staticxx.facebook.com apis.google.com/js/plusone.js widgets.getpocket.com""",
"distractions":"""intercom.io intercomcdn.com drift.com driftt.com tawk.to crisp.chat tidio.co tidiochat.com onesignal.com
pushcrew.com pushengage.com webpushr.com privy.com sumo.com optinmonster.com justuno.com wisepops.com"""}
out=pathlib.Path(__file__).parent/"extension/rules"
for n,t in L.items():
    d=[x for x in t.split() if "/" not in x]
    assert len(d)==len(set(d)),n
    (out/f"{n}.json").write_text(json.dumps([{"id":1,"priority":1,"action":{"type":"block"},"condition":{"requestDomains":d,"domainType":"thirdParty"}}],indent=1))
    print(n,len(d))
