# Original score for the film, synthesised from scratch (no samples). Writes score-v3.wav.
import numpy as np, scipy.signal as sg, scipy.io.wavfile as wf, re
SR=48000; T=62.0; N=int(SR*T); rng=np.random.default_rng(1231)
bus={k:np.zeros((N+SR*8,2)) for k in('piano','kal','pad','str','choir','bass','drum','fx')}
NOTE=dict(C=0,D=2,E=4,F=5,G=7,A=9,B=11)
def m(n):
    a=re.match(r'([A-G])([#b]?)(\d)',n); return 12*(int(a[3])+1)+NOTE[a[1]]+{'#':1,'b':-1,'':0}[a[2]]
hz=lambda n:440*2**(((m(n) if isinstance(n,str) else n)-69)/12)
def put(b,x,t,g=1,pan=0):
    i=max(0,int(t*SR)); x=x[:len(bus[b])-i]
    a=(pan+1)*np.pi/4
    if x.ndim==1: x=np.c_[x*np.cos(a),x*np.sin(a)]*1.0
    bus[b][i:i+len(x)]+=g*x
def filt(x,f,kind='lp',o=2): return sg.sosfilt(sg.butter(o,f,kind,fs=SR,output='sos'),x,axis=0)
def piano(n,v=.6,d=5):
    f=hz(n); t=np.arange(int(d*SR))/SR; out=np.zeros((len(t),2)); B=.00035
    for k in range(1,16):
        fk=f*k*np.sqrt(1+B*k*k)
        if fk>9000: break
        amp=np.exp(-(k-1)*(.62-.28*v))*(1 if k!=7 else .3)
        tau=(3.6*(220/f)**.45)/(1+.35*(k-1))
        for ch in(0,1):
            for det in(-.35,.3):
                p=rng.uniform(0,.6); env=.72*np.exp(-t/(tau*.35))+.28*np.exp(-t/tau)
                out[:,ch]+=amp*.5*env*np.sin(2*np.pi*(fk*2**((det+(.12 if ch else -.12))/1200))*t+p)
    att=np.minimum(1,t/.006)[:,None]
    th=filt(rng.standard_normal(len(t))*np.exp(-t/.018),[150,900],'bandpass')*.10
    return (out*att+th[:,None])*v*np.minimum(1,(d-t)/.4)[:,None]
def kal(n,v=.5,d=2.6):   # ceramic / kalimba tile
    f=hz(n);t=np.arange(int(d*SR))/SR
    x=np.sin(2*np.pi*f*t)*np.exp(-t/.75)+.30*np.sin(2*np.pi*f*2.0*t)*np.exp(-t/.4)+.16*np.sin(2*np.pi*f*5.43*t)*np.exp(-t/.07)+.07*np.sin(2*np.pi*f*9.1*t)*np.exp(-t/.03)
    return x*np.minimum(1,t/.0015)*v*np.minimum(1,(d-t)/.2)
def pad(notes,t0,t1,g=.1,bright=1500,a=.8,r=1.4,g1=None):
    L=int((t1-t0+r)*SR);t=np.arange(L)/SR;out=np.zeros((L,2))
    for n in notes:
        f=hz(n)
        for j in range(6):
            det=rng.uniform(-9,9); vib=3*np.sin(2*np.pi*rng.uniform(4.2,5.4)*t+rng.uniform(0,6))*np.minimum(1,t/1.5)
            ph=np.cumsum(f*2**((det+vib)/1200))/SR+rng.uniform()
            x=np.zeros(L)
            for k in range(1,13):
                if f*k<8000: x+=np.sin(2*np.pi*k*ph)/k**1.25
            p=(j/5)*2-1; out[:,0]+=x*(1-p*.7);out[:,1]+=x*(1+p*.7)
    env=np.minimum(1,t/a)**1.3*np.clip((t1-t0+r-t)/r,0,1)**1.5*np.linspace(1,(g1 or g)/g,L)
    put('pad',filt(out,bright)*env[:,None],t0,g/6/len(notes)**.5)
def bass(n,t0,d,g=.3):
    f=hz(n);t=np.arange(int((d+.25)*SR))/SR
    x=np.sin(2*np.pi*f*t)+.35*np.sin(4*np.pi*f*t)+.12*np.sin(6*np.pi*f*t)
    put('bass',np.tanh(x*1.1)*np.minimum(1,t/.02)*np.exp(-t/2.8)*np.clip((d+.25-t)/.25,0,1),t0,g)
def kick(t0,g=.5):
    t=np.arange(int(.5*SR))/SR;put('drum',np.sin(2*np.pi*(47*t+3.2*(1-np.exp(-t/.03))))*np.exp(-t/.14)*np.minimum(1,t/.002),t0,g)
def shk(t0,g=.05,pan=.3):
    t=np.arange(int(.12*SR))/SR;put('drum',filt(rng.standard_normal(len(t)),6500,'hp')*np.exp(-t/.03)*np.minimum(1,t/.008),t0,g,pan)
def tick(t0,g=.1,pan=-.2):
    t=np.arange(int(.1*SR))/SR;put('drum',(np.sin(2*np.pi*2350*t)+.6*np.sin(2*np.pi*3710*t))*np.exp(-t/.012),t0,g,pan)
def swell(t0,t1,g=.12):
    L=int((t1-t0)*SR);u=np.linspace(0,1,L);x=rng.standard_normal((L,2));put('fx',(filt(x,[300,2500],'bandpass')*(1-u)[:,None]+filt(x,[1500,9000],'bandpass')*u[:,None])*(u**3)[:,None],t0,g)
def boom(t0,g=.6,d=2.5):
    t=np.arange(int(d*SR))/SR;put('fx',np.sin(2*np.pi*(36.7*t+2.2*(1-np.exp(-t/.05))))*np.exp(-t/(d*.3)),t0,g)
def arp(notes,t0,beat,nb,g=.22,seq=(0,2,1,3,2,4,3,1)):
    for i in range(int(nb*2)):
        put('kal',kal(notes[seq[i%8]%len(notes)],(.62 if i%4==0 else .42)*rng.uniform(.88,1.1)),t0+i*beat/2+rng.uniform(0,.006),g,.55*(-1)**i)
def mel(lst,t0,beat,g=.3):
    for b,n,v in lst: put('piano',piano(n,v),t0+b*beat+rng.uniform(0,.01),g)
def chord(ns,t,v=.45,g=.26,roll=.018):
    for i,n in enumerate(ns): put('piano',piano(n,v,6),t+i*roll,g)
def groove(t0,b,nb,lvl=1):
    for i in range(nb):
        if i%2==0: kick(t0+i*b,.42*lvl)
        for h in(.5,): shk(t0+(i+h)*b,.055*lvl,.35)
        shk(t0+(i+.75)*b,.022*lvl,-.35)
        if i%4==3: tick(t0+i*b,.05*lvl)


def line(ev,g=.2,voices=6,br=3200,oct=0):   # expressive string section playing a legato line: (t,note,dur,vel)
    t0=ev[0][0]-.05;t1=max(e[0]+e[2] for e in ev)+.9;L=int((t1-t0)*SR);t=np.arange(L)/SR+t0
    pitch=np.zeros(L);amp=np.zeros(L)
    for i,(a,n,d,v) in enumerate(ev):
        pitch[t>=a-.03]=m(n)+oct; u=np.clip((t-a)/d,0,1)
        seg=(t>=a)&(t<a+d); amp[seg]=v*(.72+.28*np.sin(np.pi*u[seg]))
    pitch[t<ev[0][0]]=m(ev[0][1])+oct
    k=lambda x,w:sg.fftconvolve(np.r_[np.full(w,x[0]),x,np.full(w,x[-1])],np.hanning(w)/np.hanning(w).sum(),'same')[w:-w]
    pitch=k(pitch,int(.085*SR));amp=k(amp,int(.20*SR));out=np.zeros((L,2))
    for j in range(voices):
        vib=.13*np.sin(2*np.pi*rng.uniform(5,5.9)*t+rng.uniform(0,6))*np.clip((t-t0)/.8,0,1)
        ph=np.cumsum(440*2**((pitch+rng.uniform(-.07,.07)+vib-69)/12))/SR+rng.uniform()
        x=sum(np.sin(2*np.pi*h*ph)/h**1.1*(1 if h%2 else .85) for h in range(1,13))
        p=(j/(voices-1))*2-1;out[:,0]+=x*(1-.6*p);out[:,1]+=x*(1+.6*p)
    out=filt(out,br);out=out+.35*filt(out,[900,1500],'bandpass',1)
    put('str',out*amp[:,None],t0,g/voices**.6)
def choir(notes,t0,t1,g=.1,a=.7,r=1.2):
    L=int((t1-t0+r)*SR);t=np.arange(L)/SR;src=np.zeros((L,2))
    for n in notes:
        for j in range(5):
            ph=np.cumsum(hz(n)*2**((rng.uniform(-14,14)+14*np.sin(2*np.pi*rng.uniform(4.6,5.6)*t+rng.uniform(0,6)))/1200))/SR+rng.uniform()
            x=sum(np.sin(2*np.pi*h*ph)/h**.8 for h in range(1,11));p=j/2-1
            src[:,0]+=x*(1-.7*p);src[:,1]+=x*(1+.7*p)
    y=filt(src,[520,860],'bandpass',1)+.6*filt(src,[950,1300],'bandpass',1)+.18*filt(src,[2400,3100],'bandpass',1)+.25*filt(src,450)
    put('choir',y*(np.minimum(1,t/a)**1.4*np.clip((t1-t0+r-t)/r,0,1)**1.5)[:,None],t0,g/5/len(notes)**.5)
def taiko(t0,g=.5,pan=0,f=62):
    t=np.arange(int(1.1*SR))/SR
    x=np.sin(2*np.pi*(f*t+2.0*(1-np.exp(-t/.035))))*np.exp(-t/.26)+.35*np.sin(2*np.pi*f*1.59*t)*np.exp(-t/.13)+.35*filt(rng.standard_normal(len(t)),[200,1800],'bandpass')*np.exp(-t/.03)
    put('drum',x*np.minimum(1,t/.002),t0,g,pan)
def cym(t0,g=.05,d=3.5):
    t=np.arange(int(d*SR))/SR;x=filt(rng.standard_normal((len(t),2)),[4200,13000],'bandpass')
    put('fx',x*(np.exp(-t/.9)*np.minimum(1,t/.01))[:,None],t0,g)
def ev(lst,t0,b): return [(t0+a*b,n,d*b,v) for a,n,d,v in lst]

# --- 0-11: question. B minor, alone; the injected text brings a wrong note
b=11/16
pad(['B2','F#3'],0,5.5,.07,700,2); pad(['G2','D3','F#3'],2.75,5.5,.06,800,1.2)
mel([(0.3,'B3',.35),(1.5,'F#4',.42),(3,'D5',.45),(4,'C#5',.42),(5,'A4',.38),(6,'B4',.42),(7,'F#4',.3)],0,b,.34)
bass('B1',0.05,2.6,.16);bass('G1',2.75,2.7,.18)
pad(['E2','B2','G3'],5.5,8.25,.08,900,.5);pad(['E2','Bb2','G3','C#4'],8.25,10.95,.09,1100,.6,.08,.19)
bass('E1',5.5,2.7,.24);bass('E1',8.25,2.7,.26)
mel([(8,'E4',.4),(9.5,'G4',.42),(11,'A#4',.45),(12,'E4',.4),(13,'G4',.45),(14,'A#4',.5),(15,'C#5',.55)],0,b,.32)
for i in range(16): tick(5.5+i*b/2,.03+.004*i,.4*(-1)**i)
for i in range(8,16,2): kick(i*b,.3)
swell(8.8,10.98,.13)
line(ev([(4,'F#3',4,.5),(8,'G3',4,.65),(12,'A#3',3.9,.95)],0,b),.10,4,1500)
# --- three signers = three notes
S=dict(S1='A4',S2='D5',S3='F#5')
def signer(s,t,g=.5):
    g*=.68
    put('kal',kal(S[s],.9,3.5),t,g,{'S1':-.4,'S2':0,'S3':.4}[s]); put('piano',piano(S[s],.6),t,.2); put('kal',kal(m(S[s])+12,.4),t,g*.4)
signer('S1',11.52);signer('S2',11.87);signer('S3',12.22)
# --- A 12.22-20.64, 12 beats
t0=12.22;b=(20.64-t0)/12;boom(t0,.32)
for i,(c,r,a) in enumerate([(['D3','A3','E4','F#4'],'D2',['D4','F#4','A4','D5','E5']),(['B2','F#3','A3','D4'],'B1',['B3','F#4','A4','D5','F#5']),(['G2','D3','B3','F#4'],'G1',['B3','D4','G4','B4','F#5'])]):
    s=t0+4*b*i;pad(c,s,s+4*b,.13,1700,.5);bass(r,s,3.6*b,.27);arp(a,s,b,4,.2);chord([r[0]+'3']+c[2:],s,.38,.2)
groove(t0,b,12,.75)
mel([(1,'E5',.42),(2,'F#5',.48),(3,'A5',.5),(4,'F#5',.48),(6,'D5',.42),(7,'E5',.4),(8,'D5',.42)],t0,b,.24)
line(ev([(0,'F#3',2,.6),(2,'A3',2,.65),(4,'B3',3,.7),(7,'A3',1,.6),(8,'B3',2,.7),(10,'D4',2,.85)],t0,b),.12,5,1900)
signer('S1',19.04,.42);signer('S2',19.44,.42);swell(19.5,20.62,.08)
# --- B 20.64-34.27, 20 beats
t0=20.64;b=(34.27-t0)/20;boom(t0,.38);chord(['D3','A3','D4','F#4','A4','D5'],t0,.6,.24)
B=[(['F#2','D3','A3','D4'],'F#1',['D4','F#4','A4','D5','F#5']),(['G2','D3','B3','F#4'],'G1',['D4','G4','B4','D5','F#5']),(['E2','B2','G3','D4','F#4'],'E1',['B3','E4','G4','B4','F#5']),(['A2','E3','A3','D4'],'A1',None),(['A2','E3','G3','B3'],'A1',None)]
for i,(c,r,a) in enumerate(B):
    s=t0+4*b*i;pad(c,s,s+4*b,.13 if i<3 else .11,1800 if i<3 else 1100,.45,1.2,.13 if i<3 else(.11 if i==3 else .2))
    bass(r,s,3.7*b,.27 if i<3 else .18)
    if a: arp(a,s,b,4,.2 if i<2 else .16)
groove(t0,b,12,.95)
mel([(1,'A5',.45),(2,'F#5',.45),(3,'E5',.42),(4,'D5',.48),(5.5,'B4',.4),(6,'D5',.42),(7,'G5',.48),(8,'F#5',.5),(10,'E5',.42),(11,'D5',.38),(12,'E5',.4),(14,'D5',.32),(15,'A4',.3)],t0,b,.25)
line(ev([(0,'A4',3,.7),(3,'D5',1,.75),(4,'B4',3,.8),(7,'D5',1,.8),(8,'E5',2,.85),(10,'G5',1,.85),(11,'F#5',1,.8),(12,'E5',4,.7),(16,'C#5',1.5,.6),(17.5,'E5',1.2,.8),(18.7,'G5',1.2,1)],t0,b),.13,6,3000)
line(ev([(0,'F#3',4,.6),(4,'G3',4,.65),(8,'E3',4,.7),(12,'D4',4,.6),(16,'C#4',3.9,.8)],t0,b),.10,5,1500)
for i in range(24,40): put('kal',kal((['A4','E5','D5','E5'] if i<32 else ['A4','E5','C#5','E5'])[i%4],.3+.012*(i-24)),t0+i*b/2,.17,.6*(-1)**i)
for i in range(12,17): kick(t0+i*b,.26)          # heartbeat while the owner decides
put('kal',kal('A5',.5,3),32.22,.25);signer('S1',32.97,.45);signer('S3',33.36,.45);swell(32.9,34.25,.1)
# --- C 34.27-40.49, 9 beats: joy, then the hijack
t0=34.27;b=(40.49-t0)/9;boom(t0,.42);chord(['D3','A3','D4','F#4','A4','F#5'],t0,.65,.26)
pad(['D3','A3','D4','F#4','E4'],t0,t0+4*b,.16,2200,.3);bass('D2',t0,3.6*b,.3);arp(['D4','F#4','A4','D5','F#5'],t0,b,4,.21);groove(t0,b,4,1)
mel([(1,'E5',.45),(2,'D5',.48),(3,'A4',.4)],t0,b,.26)
line(ev([(0,'F#5',1.5,.9),(1.5,'A5',1.5,1),(3,'F#5',1,.8),(4,'D5',2,.7),(6,'C#5',1.5,.7),(7.5,'E5',1.5,1)],t0,b),.13,6,3200)
taiko(t0,.4);cym(t0,.035)
taiko(t0+7*b,.3,-.3);taiko(t0+8*b,.4,.3);taiko(t0+8.5*b,.45,-.3)
s=t0+4*b;pad(['B2','F#3','D4'],s,s+2*b,.12,1200,.3,.6);bass('B1',s,1.9*b,.28)
pad(['G2','Bb2','E3','C#4'],s+2*b,40.6,.12,1000,.4,.1,.30);bass('G1',s+2*b,3*b,.32)
mel([(4,'F#4',.42),(5,'D5',.4),(6,'E4',.45),(6.5,'G4',.45),(7,'A#4',.5),(7.5,'C#5',.52),(8,'E5',.58),(8.5,'G5',.6)],t0,b,.28)
for i in range(10): tick(s+i*b/2,.04+.008*i,.4*(-1)**i)
for i in range(4,9): kick(t0+i*b,.3+.04*(i-4))
swell(38.4,40.48,.2)
PRE={k:v.copy() for k,v in bus.items()}            # everything so far is choked by the refusal
for k in bus: bus[k][:]=0
boom(40.49,.75,1.0)
for n in('D2','Eb2','A2'): put('piano',piano(n,.8,1.2),40.49,.22)
HIT={k:v.copy() for k,v in bus.items()}
for k in bus: bus[k][:]=0
# --- D 41.83-55.42, 20 beats: relief, then the wall
t0=41.83;b=(55.42-t0)/20
pad(['G2','D3','B3'],t0+2*b,t0+4*b,.07,900,.9,1.2,.11);mel([(2,'B4',.32),(3,'D5',.34),(3.5,'A4',.32)],t0,b,.34)

line(ev([(2,'G3',2,.4),(4,'F#3',4,.6),(8,'E3',2,.75),(10,'G3',2,.85)],t0,b),.12,5,1700)
D=[(['F#2','D3','A3','E4'],'F#1',['D4','F#4','A4','D5','E5'],.11,1300),(['E2','B2','G3','D4','F#4'],'E1',['B3','E4','G4','B4','F#5'],.15,1900)]
for i,(c,r,a,g,br) in enumerate(D):
    s=t0+4*b*(i+1);L=4*b if i==0 else 3.45*b
    pad(c,s,s+L,g,br,.5,1.4 if i==0 else .35);bass(r,s,min(3.7*b,L),.18+.05*i);arp(a,s,b,4 if i==0 else 3.5,.14+.04*i);chord(c[-3:],s,.4+.07*i,.2)
line(ev([(4,'A4',2,.5),(6,'D5',2,.6),(8,'E5',1.5,.75),(9.5,'F#5',1.0,.85),(10.5,'G5',.9,1)],t0,b),.13,6,3000)
groove(t0+4*b,b,4,.45);groove(t0+8*b,b,3,.8)
for i,h in enumerate((8,9,10,10.5,11,11.25)): taiko(t0+h*b,.16+.05*i,.35*(-1)**i)
mel([(4,'D5',.36),(5,'F#5',.4),(7,'E5',.38),(8,'D5',.42),(9.5,'E5',.42),(10,'F#5',.46),(11,'G5',.5)],t0,b,.29)
swell(47.6,49.62,.17)        # a half-beat breath of near silence, then everything
# CLIMAX 49.98: the three-signer motif climbs G - A - Bb - C and arrives home on D
K=t0+12*b;boom(K,.6,3);cym(K,.07);taiko(K,.6)
H=[(['G2','D3','B3','D4','G4'],'G1',['D4','G4','B4'],'D5'),(['A2','E3','A3','C#4','E4'],'A1',['E4','A4','C#5'],'E5'),(['Bb2','F3','Bb3','D4','F4'],'Bb1',['F4','Bb4','D5'],'F5'),(['C3','G3','C4','E4','G4'],'C2',['G4','C5','E5'],'G5')]
top=[]
for i,(c,r,mo,tp) in enumerate(H):
    s=K+2*b*i;e=s+2*b
    pad(c,s,e,.20+.02*i,2600+450*i,.10,.35);bass(r,s,1.9*b,.30);choir(c[1:],s,e,.10+.018*i,.15,.4)
    chord(c,s,.58+.04*i,.17,.012)
    for j,n in enumerate(mo):                       # S1 S2 S3
        v=.62+.05*i;put('piano',piano(n,v),s+j*b/2+rng.uniform(0,.006),.27);put('piano',piano(m(n)+12,v*.8),s+j*b/2+.004,.15)
        put('kal',kal(m(n)+12,.6),s+j*b/2,.17,(-.5,0,.5)[j])
    put('piano',piano(m(mo[1])+12,.55),s+1.5*b,.2)
    for q in range(8): put('kal',kal(m(mo[(0,2,1,2)[q%4]])+12,.34),s+q*b/4,.10,.7*(-1)**q)
    top.append((s,tp,2*b,.85+.07*i))
    taiko(s,.36+.03*i);taiko(s+1*b,.22,-.4);taiko(s+1.5*b,.25,.4)
    for q in range(4): shk(s+(q/2+.25)*b,.05,.4*(-1)**q)
    kick(s,.45);kick(s+b,.38)
line(top,.20,8,4200);line(top,.09,6,5200,12)
line([(K+2*b*i,n,2*b,.9) for i,n in enumerate(('B3','C#4','D4','E4'))],.13,6,2200)
for q,h in enumerate((6.5,6.75,7,7.25,7.5,7.75)): taiko(K+h*b,.16+.035*q,.45*(-1)**q)
swell(53.2,55.4,.2)
chord(['D3','A3','F#4','D5'],58.15,.34,.2,.06)
for i,n in enumerate(('A5','D6','F#6','A6')): put('kal',kal(n,.3),59.3+i*.13,.16,(-.5,-.15,.15,.5)[i])
# --- logo: S1 S2 S3 together, whole chord
t0=55.42;boom(t0,.6,3);taiko(t0,.8);cym(t0,.08,4);choir(['D3','A3','D4','F#4','A4'],t0,58.4,.15,.08,2.4)
line([(t0,'A5',.75,1.0),(t0+.75,'F#5',3.4,.8)],.17,8,4000);line([(t0,'D4',4.0,.9)],.12,6,2200);chord(['D2','A2','D3','A3','D4','F#4','A4','D5'],t0,.62,.24,.022)
pad(['D3','A3','D4','F#4','E4','A4'],t0,59.6,.2,2400,.12,2.2,.09);bass('D2',t0,3.4,.3)
for i,s in enumerate(('S1','S2','S3')): signer(s,t0+.34+i*b/2,.36)
put('piano',piano('D6',.4),t0+.34+3*b/2+.1,.24);put('kal',kal('A6',.3),t0+.34+2*b,.14,.3)
POST=bus
# --- mix: hall reverb, choke, sidechain-free soft glue
def ir(d=3.0):
    n=int(d*SR);t=np.arange(n)/SR;x=rng.standard_normal((n,2))
    y=filt(x,5200)*np.exp(-t/.42)[:,None]*.5+filt(x,1800)*np.exp(-t/.75)[:,None]
    y=filt(y,180,'hp')*np.minimum(1,t/.012)[:,None];y=np.r_[np.zeros((int(.022*SR),2)),y];return y/np.sqrt((y**2).sum(0))
IR=ir()
W=dict(piano=(.95,.30),kal=(1.2,.5),pad=(1.75,.55),bass=(.85,0),drum=(1.15,.1),fx=(.8,.18),str=(1.15,.6),choir=(3.6,2.2))
def mixdown(bs):
    bs=dict(bs);q=bs['kal'];e=q.copy()
    for j,(d,g) in enumerate(((.515,.30),(1.03,.15))):
        k=int(d*SR);z=np.zeros_like(q);z[k:]=q[:-k][:,::-1] if j%2==0 else q[:-k];e+=g*filt(z,3500)
    bs['kal']=e;dry=sum(bs[k]*W[k][0] for k in bs);send=sum(bs[k]*W[k][1] for k in bs)
    return dry+np.stack([sg.fftconvolve(send[:,c],IR[:,c])[:len(dry)] for c in(0,1)],1)
tt=np.arange(N+SR*8)/SR
ramp=lambda a,z:np.clip((z-tt)/(z-a),0,1)[:,None]
pre=mixdown(PRE);pre=pre*ramp(40.49,40.56)
pre*=(1-.75*np.clip((tt-10.97)/.05,0,1)*np.clip((11.9-tt)/.4,0,1))[:,None]   # cut to black
out=pre+mixdown(HIT)*ramp(40.75,41.05)+mixdown(POST)
out=filt(out[:N],28,'hp');out*=np.interp(tt[:N],[0,5.5,11,12.2,18,20.7,28,32,34.2,40.5,41.8,47,49.58,49.72,49.955,49.975,60],[1.5,1.35,1.3,1.1,1.15,1.15,1.3,1.3,1.15,1.15,1.5,1.25,1.15,.22,.16,1.0,1.0])[:,None]
fade=np.clip((T-.05-tt[:N])/1.6,0,1)[:,None]**1.3;out*=fade
# tape-like glue: tames drum peaks so the climax gets big, not just spiky
out/=np.percentile(np.abs(out),99.9)/.62;out=np.tanh(out*1.05);out/=np.abs(out).max()/.85
P=103/30
for k in bus: bus[k][:]=0
for i,(t,n) in enumerate(((.344,'D4'),(.688,'A4'),(1.031,'D5'),(1.375,'F#5'))):
    pn=(-.4,.4,-.25,.25)[i];put('piano',piano(n,.5+.05*i),t,.30,pn*.5);put('kal',kal(m(n)+12,.6),t,.24,pn);kick(t,.22+.03*i)
put('piano',piano('A5',.5),1.72,.24);put('kal',kal('D6',.6,3),1.72,.26);put('kal',kal('A6',.35),1.78,.14)
pad(['D3','A3','F#4','E4'],.3,2.3,.15,2000,.5,.7,.2);choir(['D4','F#4','A4'],1.4,2.3,.07,.3,.6);bass('D2',.344,2.0,.2)
swell(1.9,2.84,.13);boom(2.80,.55,1.4);put('piano',piano('B1',.6,3),2.80,.3)
intro=mixdown(bus)[:N+int(P*SR)]
print('intro peak',np.abs(intro).max(),'film peak',np.abs(out).max())
full=np.zeros((N+int(P*SR),2));full[int(P*SR):]=out;full+=np.tanh(intro/np.abs(intro).max()*1.1)*.62
wf.write('score-v3.wav',SR,(np.clip(full,-1,1)*2**31*.98).astype(np.int32))
# --- stem report
secs=[(0,5.5),(5.5,11),(12.3,20.6),(20.7,32),(34.3,37),(42,49.9),(50,55.4),(55.5,58)]
for k in PRE:
    x=(PRE[k]+HIT[k]+POST[k])*W[k][0]
    print(k.ljust(6),[round(float(20*np.log10(np.sqrt(np.mean(x[int(a*SR):int(z*SR)]**2))+1e-6)),1) for a,z in secs])

print('gain check, 0.5s rms');z=[round(float(20*np.log10(np.sqrt(np.mean(out[i:i+SR//2]**2))+1e-6))) for i in range(0,N,SR//2)];print(z)
