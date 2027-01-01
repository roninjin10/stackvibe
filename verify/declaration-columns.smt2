; The seven non-id forms replace a keyword, leaving a contiguous name and
; body. Model lookup in the three copied runs using one-based columns.
(set-logic QF_LIA)
(declare-const indent Int)
(declare-const keyword Int)
(declare-const replacement Int)
(declare-const space Int)
(declare-const name Int)
(declare-const body Int)
(declare-const x Int)
(assert (and (>= indent 0) (> keyword 0) (> replacement 0) (> space 0)
             (> name 0) (> body 0) (>= x 1)))
(define-fun src () Int (+ 1 indent keyword space))
(define-fun dst () Int (+ 1 indent replacement space))
(define-fun srcEnd () Int (+ src name body))
(define-fun dstEnd () Int (+ dst name body))

(define-fun inside ((c Int) (first Int) (size Int)) Bool
  (and (<= first c) (< c (+ first size))))
(define-fun lookup ((c Int)) Int
  (ite (inside c 1 indent) c
    (ite (inside c dst name) (+ src (- c dst))
      (ite (inside c (+ dst name) body) (+ src name (- c (+ dst name)))
        (ite (= c dstEnd) srcEnd 1)))))

; Independent specification: count backwards from EOL through the entire
; unchanged suffix. The split between name and body has no significance.
(define-fun fromEnd ((c Int)) Int
  (let ((remaining (- dstEnd c)))
    (ite (<= c indent) c
      (ite (and (<= 0 remaining) (<= remaining (+ name body)))
        (- srcEnd remaining) 1))))

; Check consistency first, then search for any counterexample.
(check-sat)
(push)
(assert (not (and
  (= (lookup x) (fromEnd x))
  (<= 1 (lookup x)) (<= (lookup x) srcEnd)
  (=> (<= x indent) (= (lookup x) x))
  (=> (and (< indent x) (< x dst)) (= (lookup x) 1))
  (=> (and (<= src x) (<= x srcEnd))
      (= (lookup (+ x (- replacement keyword))) x))
  (=> (> x dstEnd) (= (lookup x) 1)))))
(check-sat)
(pop)
