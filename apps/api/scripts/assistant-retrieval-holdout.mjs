// Synthetic papers reserved for evaluation. Each passage is a separate page.
// Targets are zero-based within a paper. Group scores share the same evidence.
export const holdout = [
  {
    passages: [
      'A pilot survey used 12 hydrophones along the inner breakwater. Two sites next to the ferry terminal were dropped before the main survey because their moorings moved at high tide.',
      'For the main survey we lowered each hydrophone to 3 m below the surface. A pressure logger recorded depth once a minute to check that tidal motion did not displace the instrument.',
      'We estimated clock drift from the time difference between acoustic pulses at deployment and recovery. Linear interpolation between these two offsets put the recordings on a common time axis.',
      'The reference hydrophone was calibrated in a tank before deployment. A continuous 1 kHz tone of known pressure let us convert voltage to sound pressure level in decibels.',
      'Automatic Identification System (AIS) tracks supplied the vessel labels. A passage was left unlabelled if two ships came within 400 m of the same hydrophone during the same minute.',
      'During gaps in the AIS feed, an observer logged ferry arrivals at the terminal. These records were used to estimate feed coverage and were excluded from the training labels.',
      'We split the recordings into 30 second clips. To prevent leakage, all clips from the same vessel were assigned to a single fold, even when the ship returned on different days.',
      'Wave impacts on the moorings produced brief bursts below 80 Hz. Removing this band reduced false alarms during storms but made slow cargo ships harder to detect.',
      'The 30 second classifier outperformed the shorter baseline at the outer pier. At the ferry terminal both models missed departures masked by simultaneous engine starts.',
    ],
    probes: [
      {
        target: 2,
        group: 'literal',
        question:
          'How was clock drift estimated between deployment and recovery?',
      },
      {
        target: 2,
        group: 'paraphrase',
        question:
          'What gave the team a way to synchronise devices that gradually fell out of step?',
      },
      {
        target: 2,
        group: 'cross',
        question:
          'Nhóm đã đưa các bản thu về cùng một trục thời gian bằng cách nào khi đồng hồ chạy lệch dần?',
      },
      {
        target: 4,
        group: 'literal',
        question:
          'Under what condition did a vessel passage with AIS tracks remain unlabelled?',
      },
      {
        target: 4,
        group: 'paraphrase',
        question:
          'When could the researchers see the ships on the tracking system but still not say which one made the sound?',
      },
      {
        target: 4,
        group: 'cross',
        question:
          'Trong trường hợp nào nhóm vẫn có dữ liệu hành trình mà không gán được tiếng động cho một tàu cụ thể?',
      },
      {
        target: 6,
        group: 'literal',
        question:
          'How did the study prevent leakage when dividing 30 second clips into folds?',
      },
      {
        target: 6,
        group: 'paraphrase',
        question:
          'If a boat came back the next week, could the earlier visit be used to train the model and the later one to test it?',
      },
      {
        target: 6,
        group: 'cross',
        question:
          'Khi chia tập để kiểm định chéo, nhóm xử lý các lần ghé cảng khác ngày của cùng một con tàu ra sao?',
      },
      {
        target: 7,
        group: 'literal',
        question:
          'What was the cost of removing the band below 80 Hz to reduce false alarms?',
      },
      {
        target: 7,
        group: 'paraphrase',
        question:
          'Which traffic became easier to overlook after the researchers filtered out noise from rough seas?',
      },
      {
        target: 7,
        group: 'cross',
        question:
          'Việc lọc tiếng sóng đập vào dây neo khi có bão khiến hệ thống khó phát hiện loại phương tiện nào hơn?',
      },
      {
        target: 1,
        group: 'literal',
        question:
          'How often did the pressure logger record depth during the main survey?',
      },
      {
        target: 1,
        group: 'paraphrase',
        question:
          'At what interval did the team check whether the underwater microphone had shifted vertically with the tide?',
      },
      {
        target: 1,
        group: 'cross',
        question:
          'Trong đợt khảo sát chính, thiết bị đo áp suất ghi nhận độ sâu bao lâu một lần?',
      },
    ],
  },
  {
    passages: [
      'The citywide tree inventory was three years older than the thermal imagery. We compared the inventory with recent aerial photographs and excluded blocks that had lost more than a quarter of their canopy.',
      'We used Landsat 8 thermal imagery to map land surface temperature (LST). The operational cloud mask was expanded by two pixels because cloud shadows contaminated adjacent roofs.',
      'Each shaded street was paired with a nearby unshaded street of similar width and orientation. Matching also required the same paving material to control for differences in heat storage.',
      'Air temperature probes were shielded from direct sunlight and mounted 2 m above the pavement. We averaged their readings over the ten minutes centred on each satellite overpass.',
      'At noon the median LST difference between shaded and unshaded pavement was 4.6 °C. For near-surface air the median contrast fell to 0.8 °C across the same street pairs.',
      'A sensitivity analysis replaced the two-pixel cloud buffer with a four-pixel buffer. This removed 18 additional roofs but changed the estimated rooftop cooling by less than 0.1 °C.',
      'On narrow streets, a single thermal pixel often contained both roofs and pavement. We reported no street-level LST estimate when pavement occupied less than 60 percent of the pixel.',
      'The evening bicycle transects began 90 minutes after sunset. Their route direction alternated on successive nights so that the same neighbourhood would not always be visited at the coolest hour.',
      'We calculated uncertainty by resampling entire neighbourhoods 1,000 times. Treating individual streets as independent observations yielded narrower intervals because nearby pairs shared weather conditions.',
    ],
    probes: [
      {
        target: 0,
        group: 'literal',
        question:
          'How did the researchers decide which blocks to exclude when updating the tree inventory with aerial photographs?',
      },
      {
        target: 0,
        group: 'paraphrase',
        question:
          'How much tree cover could disappear between the old survey and the new images before an area was dropped?',
      },
      {
        target: 0,
        group: 'cross',
        question:
          'Do bản kiểm kê cây xanh đã cũ, nhóm loại những ô phố nào sau khi đối chiếu với ảnh chụp từ trên cao?',
      },
      {
        target: 3,
        group: 'literal',
        question:
          'Over what period were air temperature readings averaged around each satellite overpass?',
      },
      {
        target: 3,
        group: 'paraphrase',
        question:
          'Did the ground sensors contribute a single instantaneous value when the spacecraft passed overhead, or a summary of several readings?',
      },
      {
        target: 3,
        group: 'cross',
        question:
          'Số đo nhiệt độ không khí tại mặt đất được tổng hợp trong khoảng thời gian nào quanh lúc vệ tinh bay qua?',
      },
      {
        target: 4,
        group: 'literal',
        question:
          'At noon, how did the median contrast in near-surface air compare with the LST difference on pavement?',
      },
      {
        target: 4,
        group: 'paraphrase',
        question:
          'How much cooler was it under the trees at midday if you measured what pedestrians breathe instead of what they walk on?',
      },
      {
        target: 4,
        group: 'cross',
        question:
          'Vào giữa trưa, bóng cây làm mát mặt đường và lớp không khí sát đường chênh lệch nhau bao nhiêu theo kết quả đo trung vị?',
      },
      {
        target: 6,
        group: 'literal',
        question:
          'When was a street-level LST estimate withheld for a thermal pixel containing roofs and pavement?',
      },
      {
        target: 6,
        group: 'paraphrase',
        question:
          'What minimum share of a satellite image cell had to show the road itself for its temperature to be usable?',
      },
      {
        target: 6,
        group: 'cross',
        question:
          'Nếu một điểm ảnh chứa cả mái nhà lẫn mặt đường, nhóm áp dụng ngưỡng nào để quyết định có công bố nhiệt độ đường phố hay không?',
      },
      {
        target: 8,
        group: 'literal',
        question:
          'Why did resampling individual streets yield narrower uncertainty intervals than resampling neighbourhoods?',
      },
      {
        target: 8,
        group: 'paraphrase',
        question:
          'Which assumption would make the cooling estimates look more precise than they really were, and why?',
      },
      {
        target: 8,
        group: 'cross',
        question:
          'Vì sao lấy mẫu lại theo từng con phố thay vì cả khu dân cư có thể khiến khoảng ước lượng hẹp đi?',
      },
    ],
  },
  {
    passages: [
      'Trong buổi đầu, người học làm bài nhận diện 60 từ tiếng Anh. Mỗi người chỉ được luyện những từ mình chưa nhận ra, nên số từ cần học khác nhau giữa các cá nhân.',
      'Để chia nhóm, chúng tôi xếp người học theo điểm đọc hiểu đầu vào rồi bốc thăm trong từng khối 6 người. Giáo viên chỉ nhận danh sách lớp sau khi hoàn tất bước này.',
      'Ở nhóm ôn cách quãng, một từ trả lời đúng sẽ xuất hiện lại sau 1 ngày, sau đó là 3 ngày và 7 ngày. Nếu trả lời sai ở bất kỳ vòng nào, từ đó quay lại đầu lịch ôn.',
      'Nhóm đối chứng ôn dồn vào một buổi cuối tuần. Phần mềm giới hạn tổng thời gian luyện của mỗi người bằng thời lượng đã ghi nhận ở một người thuộc nhóm ôn cách quãng có cùng mức đọc hiểu.',
      'Bài kiểm tra ngay sau buổi học yêu cầu chọn một trong bốn nghĩa tiếng Việt. Hệ thống đảo vị trí các phương án sau mỗi lượt để tránh việc ghi nhớ thứ tự đáp án.',
      'Sau 14 ngày, người học tự gõ từ tiếng Anh khi nhìn thấy nghĩa tiếng Việt. Hai giám khảo chấm độc lập và chấp nhận lỗi gõ một ký tự nếu từ viết ra không trùng với một từ khác có nghĩa.',
      'Tỷ lệ nhớ đúng sau 14 ngày của nhóm ôn cách quãng cao hơn nhóm ôn dồn 9 điểm phần trăm. Chênh lệch ở bài kiểm tra ngay sau buổi học chỉ là 2 điểm phần trăm.',
      'Khi mất mạng, ứng dụng lưu thời điểm trả lời trên thiết bị. Máy chủ dùng mã lượt học để loại bản ghi trùng khi đồng bộ, đồng thời giữ nguyên thời gian trả lời ban đầu.',
      'Một số người học bỏ bài kiểm tra sau 14 ngày nhưng vẫn làm bài ngay sau buổi học. Chúng tôi giữ điểm của họ trong phân tích ngắn hạn và báo cáo riêng số trường hợp vắng mặt ở mỗi nhóm.',
    ],
    probes: [
      {
        target: 1,
        group: 'literal',
        question:
          'Điểm đọc hiểu đầu vào được dùng thế nào khi bốc thăm chia nhóm?',
      },
      {
        target: 1,
        group: 'paraphrase',
        question:
          'Nhóm nghiên cứu làm gì để hạn chế tình trạng các bạn đọc tốt từ trước đều rơi vào cùng một lớp?',
      },
      {
        target: 1,
        group: 'cross',
        question:
          'How did the investigators balance prior reading proficiency when assigning learners to the study arms?',
      },
      {
        target: 2,
        group: 'literal',
        question:
          'Ở nhóm ôn cách quãng, lịch ôn của một từ thay đổi thế nào nếu người học trả lời sai?',
      },
      {
        target: 2,
        group: 'paraphrase',
        question:
          'Học viên đã nhớ đúng vài lần nhưng lần sau lại quên thì lần gặp lại mục đó được sắp xếp ra sao?',
      },
      {
        target: 2,
        group: 'cross',
        question:
          'What happens to the review schedule for an item if a learner misses it after several successful attempts?',
      },
      {
        target: 5,
        group: 'literal',
        question:
          'Sau 14 ngày, hai giám khảo chấp nhận lỗi gõ một ký tự trong điều kiện nào?',
      },
      {
        target: 5,
        group: 'paraphrase',
        question:
          'Khi phải tự nhập đáp án thay vì chọn sẵn, viết lệch một chữ cái có nhất thiết bị mất điểm không?',
      },
      {
        target: 5,
        group: 'cross',
        question:
          'Under what circumstances could a minor spelling mistake still earn credit on the delayed recall test?',
      },
      {
        target: 6,
        group: 'literal',
        question:
          'Chênh lệch tỷ lệ nhớ đúng giữa hai nhóm sau 14 ngày thay đổi thế nào so với ngay sau buổi học?',
      },
      {
        target: 6,
        group: 'paraphrase',
        question:
          'Lợi thế của việc học rải đều rõ hơn lúc vừa học xong hay hai tuần sau, và mức lợi thế ở mỗi lần đo là bao nhiêu?',
      },
      {
        target: 6,
        group: 'cross',
        question:
          'How large was the advantage of spaced practice over cramming on the immediate test and on the follow-up two weeks later?',
      },
      {
        target: 8,
        group: 'literal',
        question:
          'Điểm kiểm tra ngay sau buổi học được xử lý thế nào nếu người học vắng mặt sau 14 ngày?',
      },
      {
        target: 8,
        group: 'paraphrase',
        question:
          'Nếu một bạn chỉ dự lần thi đầu mà không quay lại lần sau thì kết quả đã có của bạn ấy còn được tính không?',
      },
      {
        target: 8,
        group: 'cross',
        question:
          'Did dropping out before the follow-up cause a participant’s earlier score to be discarded?',
      },
    ],
  },
];
