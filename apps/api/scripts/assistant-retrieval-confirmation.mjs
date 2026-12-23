// Independent synthetic confirmation set. Targets refer to zero-based pages.
export const holdout = [
  {
    passages: [
      'Kho tư liệu sân khấu gồm băng ghi buổi diễn và băng tập của cùng một vở. Để phân biệt hai loại khi nhãn hộp bị mất, nhóm lưu trữ tìm lời nhắc dừng cảnh của đạo diễn rồi đối chiếu với nhật ký tập.',
      'Hai bản số hóa của một cuộn băng đôi khi có tốc độ khác nhau. Nhóm căn chỉnh theo tiếng gõ phách ở đầu mỗi cảnh, sau đó co giãn trục thời gian riêng cho từng cảnh trước khi so sánh lời hát.',
      'Các lần diễn khác nhau có thể dùng cùng một hồi trống mở màn. Khi dò bản ghi trùng, chúng tôi bỏ phần mở màn và so sánh dấu vân tay âm thanh của các đoạn thoại ở giữa vở.',
      'Kịch bản in cung cấp danh sách nhân vật nhưng thường thiếu vai phụ. Nhóm lập bảng đối chiếu giữa tên vai trên áp phích và tên trong kịch bản để chuẩn hóa mục lục tra cứu.',
      'Người chú giải gắn tên nhân vật cho từng lượt thoại. Nếu hai diễn viên nói chồng lên nhau, họ tạo hai dòng có mốc thời gian giao nhau thay vì gộp cả đoạn vào lời của người nói to hơn.',
      'Trong bản chép lời dùng cho tra cứu, các biến thể phát âm địa phương được quy về cùng một dạng viết. Bản chép phục vụ nghiên cứu phương ngữ vẫn giữ nguyên cách phát âm ghi nhận trên băng.',
      'Khi âm thanh bị khuyết, người chép đánh dấu khoảng trống và ghi độ dài ước tính. Phần lời tương ứng trong kịch bản in chỉ xuất hiện ở cột tham khảo để tránh nhầm lời dự kiến với lời thực sự được diễn.',
      'Khi đo độ nhất quán của chú giải tên vai, nhóm chỉ tính các lượt thoại mà cả hai người nghe đều xác định được giọng. Những lượt có tiếng vỗ tay át lời được thống kê riêng.',
      'Công cụ tìm kiếm ban đầu trả về quá nhiều kết quả cho tên nhân vật ngắn. Bổ sung bộ lọc theo tên vở giúp giảm số đoạn thoại của các vai trùng tên trong tác phẩm khác.',
      'Bản nghe công khai được giảm tiếng rít của băng từ. Bản số hóa gốc được lưu riêng để các nghiên cứu sau có thể kiểm tra ảnh hưởng của bộ lọc lên phổ giọng hát.',
    ],
    probes: [
      {
        target: 2,
        group: 'literal',
        question:
          'Khi dò bản ghi trùng, nhóm so sánh dấu vân tay âm thanh ở phần nào của vở?',
      },
      {
        target: 2,
        group: 'paraphrase',
        question:
          'Làm sao để hai đêm diễn có tiếng trống đầu buổi giống hệt nhau không bị nhận nhầm là hai bản sao của nhau?',
      },
      {
        target: 2,
        group: 'cross',
        question:
          'Which part of a performance was used to detect duplicate recordings without being misled by a recurring musical introduction?',
      },
      {
        target: 4,
        group: 'literal',
        question:
          'Người chú giải gắn tên nhân vật và mốc thời gian thế nào khi hai diễn viên nói chồng lên nhau?',
      },
      {
        target: 4,
        group: 'paraphrase',
        question:
          'Một vai cất lời khi vai kia còn chưa nói xong thì bản ghi hội thoại thể hiện cả hai giọng bằng cách nào?',
      },
      {
        target: 4,
        group: 'cross',
        question:
          'How were simultaneous speakers represented in the time-aligned dialogue annotations?',
      },
      {
        target: 6,
        group: 'literal',
        question:
          'Với phần âm thanh bị khuyết, lời tương ứng trong kịch bản in được đặt ở đâu trong bản chép?',
      },
      {
        target: 6,
        group: 'paraphrase',
        question:
          'Nếu cuộn băng mất một đoạn nhưng trên giấy vẫn còn câu thoại, người đọc nhận biết đâu là lời chưa nghe được bằng cách nào?',
      },
      {
        target: 6,
        group: 'cross',
        question:
          'How could readers tell what the script prescribed from what was actually audible when a section of tape was missing?',
      },
      {
        target: 7,
        group: 'literal',
        question:
          'Những lượt thoại nào được tính khi đo độ nhất quán của chú giải tên vai?',
      },
      {
        target: 7,
        group: 'paraphrase',
        question:
          'Một người nhận ra ai đang nói, người còn lại chỉ nghe thấy khán giả vỗ tay. Trường hợp đó có được đưa vào phép tính mức đồng thuận không?',
      },
      {
        target: 7,
        group: 'cross',
        question:
          'What made an utterance eligible for the agreement analysis on character identity?',
      },
    ],
  },
  {
    passages: [
      'Nghiên cứu theo dõi sự thay đổi màu của gạch men theo vị trí trong lò nung. Mỗi mẻ dùng cùng một lô nguyên liệu, còn vị trí của các mẫu thử được bốc thăm lại trước khi xếp vào lò.',
      'Trước khi tráng men, chúng tôi cân từng viên gạch ở trạng thái khô. Sau khi lớp men khô hoàn toàn, phần khối lượng tăng thêm được chia cho diện tích mặt phủ để ước tính lượng men trên một đơn vị diện tích.',
      'Đầu dò ở cửa lò phản ứng nhanh khi mở cửa nhưng không phản ánh nhiệt độ ở giữa lò. Nhóm đặt thêm cặp nhiệt điện cạnh các mẫu ở tâm và lưu dữ liệu riêng cho từng vùng.',
      'Một thẻ xám chuẩn được chụp ở đầu mỗi phiên để cân bằng trắng cho máy ảnh. Phiên chụp phải thực hiện lại nếu thẻ xám ở cuối phiên cho thấy đèn đã đổi màu trong lúc đo.',
      'Bề mặt men bóng tạo ra các đốm sáng che mất màu nền. Hai kính phân cực đặt vuông góc nhau ở nguồn sáng và trước ống kính giúp triệt phần ánh sáng phản xạ trực tiếp.',
      'Máy đo màu tiếp xúc ghi giá trị CIELAB ở giữa mỗi viên gạch. Vùng ảnh đem đối chiếu với máy đo có đường kính bằng khẩu độ của đầu đo và được định vị bằng khuôn giấy.',
      'Nhóm tính độ lệch màu giữa ảnh và máy đo bằng công thức CIEDE2000. Mẫu men sẫm cho sai lệch lớn nhất dù mức biến thiên giữa các lần chụp cùng một mẫu lại thấp.',
      'Để tách ảnh hưởng của nhiệt độ nung khỏi độ dày lớp men, nhóm so sánh các viên có lượng men trên diện tích gần bằng nhau nhưng nằm ở hai vùng nhiệt khác nhau trong cùng một mẻ.',
      'Một số mẫu xuất hiện vết nứt nhỏ sau khi nguội. Các mẫu này vẫn được tính vào tỷ lệ nứt của mẻ nhưng bị loại khỏi phép đối chiếu màu vì đầu đo không nằm phẳng trên bề mặt.',
      'Khi kiểm tra độ lặp lại của máy ảnh, người vận hành nhấc viên gạch ra rồi đặt lại vào hộp chụp giữa các lần đo. Cách làm này tính cả sai số do thay đổi vị trí mẫu.',
    ],
    probes: [
      {
        target: 1,
        group: 'literal',
        question:
          'Cách ước tính lượng men trên một đơn vị diện tích từ các lần cân gạch là gì?',
      },
      {
        target: 1,
        group: 'paraphrase',
        question:
          'Hai viên có kích thước khác nhau thì nhóm dùng phép tính nào để so sánh lượng vật liệu phủ sau khi nước đã bay hơi?',
      },
      {
        target: 1,
        group: 'cross',
        question:
          'How did the researchers turn dry weights before and after coating into a size-adjusted measure of glaze application?',
      },
      {
        target: 4,
        group: 'literal',
        question:
          'Trong lúc chụp men bóng, nhóm triệt ánh sáng phản xạ trực tiếp bằng cách nào?',
      },
      {
        target: 4,
        group: 'paraphrase',
        question:
          'Họ bố trí thiết bị quang học ra sao để màu thật của viên gạch không bị lóa trên ảnh?',
      },
      {
        target: 4,
        group: 'cross',
        question:
          'What arrangement kept specular glare from obscuring the colour of glossy tiles in photographs?',
      },
      {
        target: 5,
        group: 'literal',
        question:
          'Vùng ảnh đối chiếu với máy đo màu tiếp xúc được định vị và chọn đường kính như thế nào?',
      },
      {
        target: 5,
        group: 'paraphrase',
        question:
          'Bằng cách nào họ bảo đảm phần bề mặt lấy số liệu từ bức hình trùng cả vị trí lẫn kích cỡ với chỗ thiết bị chạm vào?',
      },
      {
        target: 5,
        group: 'cross',
        question:
          'How was the camera sampling area matched to the footprint of the instrument that measured CIELAB values?',
      },
      {
        target: 8,
        group: 'literal',
        question:
          'Vì sao các mẫu có vết nứt nhỏ vẫn được tính vào tỷ lệ nứt nhưng bị loại khỏi phép đối chiếu màu?',
      },
      {
        target: 8,
        group: 'paraphrase',
        question:
          'Gạch rạn khi hạ nhiệt có bị bỏ khỏi toàn bộ nghiên cứu không, và vấn đề gì khiến một phép đo trên đó kém tin cậy?',
      },
      {
        target: 8,
        group: 'cross',
        question:
          'Which analysis retained tiles that cracked on cooling, and what prevented their use in the other analysis?',
      },
    ],
  },
  {
    passages: [
      'We observed the same star field with two small telescopes on different continents. The overlap between their observing windows allowed us to check for abrupt changes in measured brightness when switching sites.',
      'A master dark frame was constructed separately for each exposure duration. We used only frames recorded within two degrees of the detector temperature of the science image to avoid residual thermal patterns.',
      'Stars that varied in step with the target on cloudy nights were useful for tracking atmospheric transparency. We formed a reference light curve from the median flux of several nearby stars after scaling each by its nightly average.',
      'The comparison ensemble excluded any star whose brightness changes recurred at the same phase on clear nights. This prevented a periodic signal from a variable reference star from appearing in the corrected target light curve.',
      'Transit searches used a grid of trial periods. For each period we folded the observations in time and fitted a box-shaped dip, allowing its duration and depth to vary independently.',
      'A candidate was flagged as a possible eclipsing binary when the depths of odd and even dips differed beyond their uncertainties. We then folded the observations at twice the initially detected period to inspect the two eclipses separately.',
      'A second test compared the image centroid inside and outside each dip. A consistent shift toward a neighbouring star when the target brightened again suggested that the neighbour was the source of the apparent event.',
      'To measure completeness, we inserted artificial transits into the uncorrected observations and repeated the entire reduction. Inserting them after the atmospheric correction would have missed signals suppressed by that step.',
      'Most unrecovered artificial transits had periods close to one Earth day. They repeatedly fell in daylight at one site, while gaps in the observing schedule prevented the second telescope from filling in the missing events.',
      'The uncertainty on each transit time was estimated by shifting the fitted residual sequence cyclically and refitting the dip. This preserved correlations between nearby measurements that would be lost if individual residuals were shuffled.',
    ],
    probes: [
      {
        target: 3,
        group: 'literal',
        question:
          'Which stars were excluded from the comparison ensemble to keep periodic signals out of the corrected light curve?',
      },
      {
        target: 3,
        group: 'paraphrase',
        question:
          'How did the team stop a supposedly stable neighbour from lending its own rhythm to the brightness record of the object under study?',
      },
      {
        target: 3,
        group: 'cross',
        question:
          'Nhóm loại những sao nào khỏi tập đối chiếu để dao động tuần hoàn của chính chúng không bị gán nhầm cho sao mục tiêu?',
      },
      {
        target: 5,
        group: 'literal',
        question:
          'What difference between odd and even dips led the team to flag a possible eclipsing binary?',
      },
      {
        target: 5,
        group: 'paraphrase',
        question:
          'Why might the interval first reported by the search represent just half of an orbital cycle, and how did the observers check?',
      },
      {
        target: 5,
        group: 'cross',
        question:
          'Dấu hiệu nào khiến nhóm nghi ngờ hai ngôi sao đang lần lượt che khuất nhau, và họ kiểm tra lại chu kỳ ra sao?',
      },
      {
        target: 7,
        group: 'literal',
        question:
          'Why were artificial transits inserted before atmospheric correction when measuring completeness?',
      },
      {
        target: 7,
        group: 'paraphrase',
        question:
          'At what point in the processing pipeline were simulated events added so the test would include losses caused by cleaning the data?',
      },
      {
        target: 7,
        group: 'cross',
        question:
          'Khi đánh giá khả năng phát hiện, vì sao cần chèn tín hiệu giả vào số liệu thô thay vì đợi đến sau khi hiệu chỉnh ảnh hưởng của khí quyển?',
      },
      {
        target: 9,
        group: 'literal',
        question:
          'How did the team preserve correlations between residuals when estimating transit time uncertainty?',
      },
      {
        target: 9,
        group: 'paraphrase',
        question:
          'Which alternative to random reordering kept neighbouring errors together while the researchers checked how precisely they could date each dip?',
      },
      {
        target: 9,
        group: 'cross',
        question:
          'Để ước lượng độ bất định của thời điểm xảy ra từng sự kiện, nhóm xử lý chuỗi sai số thế nào để giữ quan hệ giữa các lần đo gần nhau?',
      },
    ],
  },
];
