# Midnight-Fans

incepient functionality to implement an encrypted private content sharing platform

## Description

Content creators can publish content by deploying a Post contract with a title and ipfs link.  
Subscribers can purchase the content by deploying a Purchase contract with a private age-verification check.
Deployment of a Purchase contract includes using a public key generated through a third party Javascript libary and writing it to the ledger.
The content creator pastes in an AES encryption password that is then encrypted using the subscribers public key.
The subscriber can read and decrypt the password using their private key


## Design considerations future work and pain points

For the purposes of the hackathon the scope was kept minimal but includes Compact contracts
that compile, can be deployed, and that can be successfully interacted with via a React frontend.
A private age verification check is included to excercise Midnight's private smart contract capabilities.

The onchain logic is divided into two contracts, the Post and the Purchase contracts.
The Purchase contract includes a field referencing the initial Post contract.
This design was to avoid an unbounded list of subscribers however,
more logic is required in the contract and associated offchain code to enforce the linkage.

The design assumes a symmetric AES password encryption of a media file and then asymmetric RSA key encryption of the password.
This is common practice for multimedia because AES is faster encryption mechanism for large files however, a more refined design would
only used RSA.  Additionally, this design uses a third-party JavaScript library for the RSA encryption but using Midnight's key infrastructure
would be prefered.  Another consideration is that this design assumes an encrypted video file that is available for download but a design that
used the browser's native capabilities to stream encrypted content would be more resistent to theft.
Because this is a also a stress test for the Midnight developer onboarding I wanted to include the main pain point I encountered that being
using the Lace Midnight Preview wallet.  After a certain amount of transactions with the DApp the wallet became unusable.
Additionally I experienced issues creating a new wallet and being dropped back into an old one! Only after removing the wallet and extension
and then readding the extension and instantiating a new wallet could I progress. 

